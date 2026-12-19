import ImageIO
import UIKit

private enum KeyboardLocale {
  static let preferences = KeyboardHistory.resolvedAppGroup().flatMap { UserDefaults(suiteName: $0) }
  static var language: String {
    let tag = preferences?.string(forKey: "TieZLanguage") ?? "system"
    return tag == "system" ? (Bundle.main.preferredLocalizations.first ?? "en") : tag
  }
  // iOS may list each language twice (Info.plist and the .lproj directory).
  static let bundles = Dictionary(uniqueKeysWithValues: Set(Bundle.main.localizations).compactMap { code -> (String, Bundle)? in
    guard let url = Bundle.main.url(forResource: code, withExtension: "lproj"),
          let bundle = Bundle(url: url) else { return nil }
    return (code, bundle)
  })
}

private func localized(_ key: String) -> String {
  let bundle = KeyboardLocale.bundles[KeyboardLocale.language] ?? Bundle.main
  return bundle.localizedString(forKey: key, value: key, table: nil)
}

final class KeyboardViewController: UIInputViewController, UITableViewDataSource, UITableViewDelegate {
  private static let codeRegex = try? NSRegularExpression(
    pattern: #"^\s*[$>#]|[{};]|^\s*(npm|git|cd|sudo) "#
  )

  private let table = UITableView(frame: .zero, style: .plain)
  private let status = UILabel()
  private let emptyMessage = KeyboardMessageView()
  private let feedback = KeyboardFeedback()
  private let thumbnails: NSCache<NSString, UIImage> = {
    let cache = NSCache<NSString, UIImage>()
    cache.countLimit = 20
    cache.totalCostLimit = 2 * 1024 * 1024
    return cache
  }()
  private var pendingThumbnailKeys: Set<String> = []
  private var thumbnailTasks: [String: Task<Void, Never>] = [:]
  private var items: [KeyboardClipboardItem] = []
  private var updatedAt: Date?
  private var refreshTask: Task<Void, Never>?
  private var refreshGeneration = 0
  private var refreshStatus: String?
  private var copyTask: Task<Void, Never>?
  private var copyStatus: String?
  private var copyStatusColor: UIColor?
  private var statusResetTask: Task<Void, Never>?
  private var deleteTimer: Timer?
  private var deleteHeld = false
  /// Must be a classic custom button: `UIButton.Configuration` and extra
  /// `UIAction`s break `handleInputModeList(from:with:)`, so the globe
  /// appears to do nothing / leaves you with no keyboard.
  private lazy var inputModeButton: UIButton = {
    let button = UIButton(type: .custom)
    button.setImage(
      UIImage(systemName: "globe", withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .regular)),
      for: .normal
    )
    button.tintColor = KeyboardTheme.textPrimary
    button.accessibilityLabel = localized("切换键盘")
    button.backgroundColor = .clear
    button.isOpaque = false
    return button
  }()
  private let symbols = UIStackView()
  private lazy var pageKey = makePadKey(action: true)
  private lazy var spaceKey = makePadKey(action: true)
  private var characterKeys: [(key: UIButton, number: String, symbol: String)] = []
  private var showingPunctuation = false
  private let modeKey = UIButton(type: .system)
  private lazy var refreshKey = IconKeyButton(symbol: "arrow.clockwise", pointSize: 16, accessibility: localized("立即刷新同步"))
  private lazy var deleteKey = IconKeyButton(symbol: "delete.left", pointSize: 18, accessibility: localized("删除"))

  override func loadView() {
    // A keyboard-style input view that opts in to the system click sound
    // and inherits the native iOS keyboard backdrop.
    inputView = ClickInputView(frame: .zero, inputViewStyle: .keyboard)
    view = inputView
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .clear
    view.isOpaque = false
    feedback.enabled = { [weak self] in self?.hasFullAccess ?? false }

    // System API: every touch phase must go here so tap advances and long-press
    // shows the keyboard list. Do not attach UIAction on this control.
    inputModeButton.addTarget(self, action: #selector(handleInputModeList(from:with:)), for: .allTouchEvents)

    modeKey.titleLabel?.font = .systemFont(ofSize: 15, weight: .medium)
    modeKey.setContentHuggingPriority(.defaultHigh, for: .horizontal)
    modeKey.addAction(UIAction { [weak self] _ in
      guard let self else { return }
      self.feedback.key()
      self.showSymbols(self.symbols.isHidden)
    }, for: .touchUpInside)

    refreshKey.accessibilityHint = localized("马上重新拉取剪贴板同步")
    refreshKey.addAction(UIAction { [weak self] _ in
      self?.feedback.key()
      self?.refreshNow()
    }, for: .touchUpInside)

    deleteKey.addAction(UIAction { [weak self] _ in self?.startDeleting() }, for: .touchDown)
    let release: UIControl.Event = [.touchUpInside, .touchUpOutside, .touchCancel, .touchDragExit]
    deleteKey.addAction(UIAction { [weak self] _ in self?.stopDeleting() }, for: release)

    status.font = KeyboardTheme.meta
    status.textColor = KeyboardTheme.textSecondary
    status.textAlignment = .center
    status.lineBreakMode = .byTruncatingTail
    status.setContentHuggingPriority(.defaultLow, for: .horizontal)
    // Keep status readable: temporary hints ("同步中…", "需开启完全访问")
    // were getting compressed to zero width between the icon keys.
    status.setContentCompressionResistancePriority(.defaultHigh, for: .horizontal)
    status.setContentCompressionResistancePriority(.required, for: .vertical)

    let toolbar = UIStackView(arrangedSubviews: [inputModeButton, modeKey, refreshKey, status, deleteKey])
    toolbar.axis = .horizontal
    toolbar.alignment = .fill
    toolbar.spacing = 4
    toolbar.isLayoutMarginsRelativeArrangement = true
    toolbar.directionalLayoutMargins = .init(top: 3, leading: 10, bottom: 3, trailing: 10)
    toolbar.heightAnchor.constraint(equalToConstant: 42).isActive = true

    NSLayoutConstraint.activate([
      inputModeButton.widthAnchor.constraint(equalToConstant: 38),
      modeKey.widthAnchor.constraint(greaterThanOrEqualToConstant: 48),
      refreshKey.widthAnchor.constraint(equalToConstant: 38),
      deleteKey.widthAnchor.constraint(equalToConstant: 44),
    ])

    let divider = UIView()
    divider.backgroundColor = KeyboardTheme.line
    divider.heightAnchor.constraint(equalToConstant: 1.0 / max(UIScreen.main.scale, 2.0)).isActive = true

    let history = UIView()
    history.backgroundColor = .clear
    history.isOpaque = false
    history.addSubview(table)
    history.addSubview(symbols)
    configureSymbols()
    pin(symbols, to: history)
    showSymbols(false)

    table.backgroundColor = .clear
    table.isOpaque = false
    table.backgroundView = nil
    table.contentInsetAdjustmentBehavior = .never
    table.insetsContentViewsToSafeArea = false
    table.alwaysBounceVertical = true
    table.separatorStyle = .singleLine
    table.separatorColor = KeyboardTheme.line
    table.separatorInset = UIEdgeInsets(top: 0, left: 16, bottom: 0, right: 16)
    table.layoutMargins = .zero
    table.rowHeight = UITableView.automaticDimension
    table.estimatedRowHeight = 56
    table.sectionHeaderTopPadding = 0
    table.tableHeaderView = UIView(frame: .init(x: 0, y: 0, width: 0, height: CGFloat.leastNormalMagnitude))
    table.tableFooterView = UIView(frame: .init(x: 0, y: 0, width: 0, height: CGFloat.leastNormalMagnitude))
    table.dataSource = self
    table.delegate = self
    table.register(HistoryCell.self, forCellReuseIdentifier: HistoryCell.id)

    let refresh = UIRefreshControl()
    refresh.tintColor = KeyboardTheme.textSecondary
    refresh.addAction(UIAction { [weak self] _ in
      self?.feedback.key()
      self?.refreshHistory(manual: true)
    }, for: .valueChanged)
    table.refreshControl = refresh

    let layout = UIStackView(arrangedSubviews: [toolbar, divider, history])
    layout.axis = .vertical
    layout.spacing = 0
    view.addSubview(layout)
    pin(layout, to: view)
    pin(table, to: history)

    let height = view.heightAnchor.constraint(equalToConstant: 268)
    height.priority = .defaultHigh
    height.isActive = true
    updatePanel()
  }

  override func viewWillAppear(_ animated: Bool) {
    super.viewWillAppear(animated)
    inputModeButton.accessibilityLabel = localized("切换键盘")
    refreshKey.accessibilityLabel = localized("立即刷新同步")
    refreshKey.accessibilityHint = localized("马上重新拉取剪贴板同步")
    deleteKey.accessibilityLabel = localized("删除")
    // The setup guide can confirm Full Access only when the keyboard can write to the App Group.
    if hasFullAccess {
      KeyboardLocale.preferences?.set(Date().timeIntervalSince1970, forKey: "TieZKeyboardFullAccessSeenAt")
    }
    refreshStatus = nil
    clearCopyStatus()
    showHistory(try? KeyboardHistory.read())
    showSymbols(false)
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    feedback.prepare()
    refreshHistory()
  }

  override func didReceiveMemoryWarning() {
    super.didReceiveMemoryWarning()
    thumbnails.removeAllObjects()
  }

  override func viewWillDisappear(_ animated: Bool) {
    super.viewWillDisappear(animated)
    refreshTask?.cancel()
    refreshTask = nil
    refreshKey.setLoading(false)
    copyTask?.cancel()
    copyTask = nil
    statusResetTask?.cancel()
    statusResetTask = nil
    thumbnailTasks.values.forEach { $0.cancel() }
    thumbnailTasks.removeAll()
    pendingThumbnailKeys.removeAll()
    table.refreshControl?.endRefreshing()
    stopDeleting()
  }

  /// One character on press, then more while the key is held. The timer has
  /// to run in the common mode: the default mode does not fire during a touch.
  private func startDeleting() {
    deleteHeld = true
    deleteOnce()
    scheduleDelete(after: 0.45, every: 0.1)
  }

  private func scheduleDelete(after delay: TimeInterval, every interval: TimeInterval) {
    deleteTimer?.invalidate()
    let timer = Timer(timeInterval: delay, repeats: false) { [weak self] _ in
      guard let self, self.deleteHeld else { return }
      self.deleteOnce()
      self.repeatDeleting(every: interval)
    }
    RunLoop.main.add(timer, forMode: .common)
    deleteTimer = timer
  }

  private func repeatDeleting(every interval: TimeInterval) {
    deleteTimer?.invalidate()
    var ticks = 0
    let timer = Timer(timeInterval: interval, repeats: true) { [weak self] timer in
      guard let self, self.deleteHeld else { timer.invalidate(); return }
      self.deleteOnce()
      ticks += 1
      if interval > 0.05, ticks == 8 {
        timer.invalidate()
        self.repeatDeleting(every: 0.05)
      }
    }
    RunLoop.main.add(timer, forMode: .common)
    deleteTimer = timer
  }

  private func deleteOnce() {
    feedback.key()
    textDocumentProxy.deleteBackward()
  }

  private func stopDeleting() {
    deleteHeld = false
    deleteTimer?.invalidate()
    deleteTimer = nil
  }

  // Keep the same 4 × 4 touch targets when switching between numbers and punctuation.
  private func configureSymbols() {
    symbols.axis = .vertical
    symbols.distribution = .fillEqually
    symbols.spacing = 7
    symbols.isLayoutMarginsRelativeArrangement = true
    symbols.directionalLayoutMargins = .init(top: 7, leading: 8, bottom: 7, trailing: 8)
    symbols.backgroundColor = .systemGray5
    symbols.semanticContentAttribute = .forceLeftToRight

    func inputKey(_ number: String, _ symbol: String) -> UIButton {
      let key = makePadKey()
      characterKeys.append((key, number, symbol))
      key.addAction(UIAction { [weak self, weak key] _ in
        guard let text = key?.currentTitle else { return }
        self?.feedback.key()
        self?.textDocumentProxy.insertText(text)
      }, for: .touchUpInside)
      return key
    }

    pageKey.addAction(UIAction { [weak self] _ in
      guard let self else { return }
      self.feedback.key()
      self.setPunctuation(!self.showingPunctuation)
    }, for: .touchUpInside)
    spaceKey.addAction(UIAction { [weak self] _ in
      self?.feedback.key()
      self?.textDocumentProxy.insertText(" ")
    }, for: .touchUpInside)

    let rows = [
      [inputKey("1", "，"), inputKey("2", "。"), inputKey("3", "？"), inputKey("-", "！")],
      [inputKey("4", "："), inputKey("5", "；"), inputKey("6", "、"), inputKey("/", "@")],
      [inputKey("7", "（"), inputKey("8", "）"), inputKey("9", "-"), inputKey("@", "_")],
      [pageKey, inputKey("0", "."), inputKey(".", "/"), spaceKey],
    ]
    for keys in rows {
      let row = UIStackView(arrangedSubviews: keys)
      row.semanticContentAttribute = .forceLeftToRight
      row.distribution = .fillEqually
      row.spacing = 7
      symbols.addArrangedSubview(row)
    }
  }

  private func makePadKey(action: Bool = false) -> UIButton {
    let key = UIButton(type: .system)
    key.tintColor = KeyboardTheme.textPrimary
    key.backgroundColor = UIColor { traits in
      if traits.userInterfaceStyle == .dark {
        return UIColor(white: action ? 0.23 : 0.34, alpha: 1)
      }
      return action ? .systemGray4 : .white
    }
    key.titleLabel?.font = .systemFont(ofSize: 16, weight: .medium)
    key.titleLabel?.adjustsFontSizeToFitWidth = true
    key.titleLabel?.minimumScaleFactor = 0.8
    key.layer.cornerRadius = 10
    key.layer.cornerCurve = .continuous
    key.layer.shadowOffset = CGSize(width: 0, height: 1)
    key.layer.shadowOpacity = 0.18
    key.layer.shadowRadius = 0.5
    return key
  }

  private func setPunctuation(_ visible: Bool) {
    showingPunctuation = visible
    pageKey.setTitle(visible ? "123" : localized("符号"), for: .normal)
    spaceKey.setTitle(localized("空格"), for: .normal)
    for (key, number, symbol) in characterKeys {
      let text = visible ? symbol : number
      key.setTitle(text, for: .normal)
      key.titleLabel?.font = text.first?.isNumber == true
        ? .monospacedDigitSystemFont(ofSize: 24, weight: .regular)
        : .systemFont(ofSize: 21, weight: .medium)
    }
  }

  private func showSymbols(_ visible: Bool) {
    if visible { setPunctuation(false) }
    symbols.isHidden = !visible
    table.isHidden = visible
    modeKey.setTitle(visible ? localized("记录") : "123", for: .normal)
    modeKey.accessibilityLabel = visible ? localized("查看剪贴板记录") : localized("输入数字和符号")
  }

  private func showHistory(_ history: KeyboardHistory?) {
    let remote = history.flatMap { KeyboardRemoteCache.read(for: $0) }
    items = remote?.items ?? history?.items ?? []
    updatedAt = remote?.fetchedAt ?? history?.updatedAt
    if history == nil {
      emptyMessage.show(localized("还没有开启键盘历史"), localized("在 TieZ 的「设置 → 键盘」里打开"), symbol: "keyboard")
    } else if history?.connectionID == nil {
      emptyMessage.show(localized("还没有记录"), localized("在 TieZ 设置里开启「键盘自动拉取」，或打开 TieZ 记录页拉取一次"), symbol: "arrow.triangle.2.circlepath")
    } else if !hasFullAccess {
      emptyMessage.show(localized("需要「允许完全访问」"), localized("在系统设置 → 通用 → 键盘 → 键盘 → TieZ → 剪贴板中打开，才能从 WebDAV 拉取"), symbol: "lock.shield")
    } else if refreshStatus != nil, refreshStatus != localized("同步中…") {
      emptyMessage.show(localized("暂时连不上 WebDAV"), localized("检查网络后点上方刷新重试"), symbol: "wifi.exclamationmark")
    } else {
      emptyMessage.show(localized("暂无已同步的记录"), localized("电脑上复制的内容会出现在这里"), symbol: "doc.on.clipboard")
    }
    table.backgroundView = items.isEmpty ? emptyMessage : nil
    table.refreshControl?.isEnabled = history?.connectionID != nil && hasFullAccess
    table.reloadData()
    updatePanel()
  }

  /// Starts a pull even if one is already running.
  private func refreshNow() {
    refreshGeneration += 1
    refreshTask?.cancel()
    refreshTask = nil
    refreshHistory(manual: true)
  }

  private func refreshHistory(manual: Bool = false) {
    guard refreshTask == nil else { return }
    if copyTask == nil { clearCopyStatus() }
    let storedHistory = try? KeyboardHistory.read()
    guard let history = storedHistory, history.connectionID != nil, hasFullAccess else {
      table.refreshControl?.endRefreshing()
      refreshKey.setLoading(false)
      refreshStatus = nil
      if manual {
        if storedHistory?.connectionID == nil {
          showTemporaryStatus(localized("请先在 App 配置同步"), color: KeyboardTheme.textSecondary)
        } else {
          showTemporaryStatus(localized("需开启完全访问"), color: KeyboardTheme.textSecondary)
        }
      } else if storedHistory?.connectionID != nil {
        refreshStatus = localized("离线")
      }
      showHistory(storedHistory)
      return
    }

    refreshStatus = localized("同步中…")
    refreshKey.setLoading(true)
    updatePanel()
    let generation = refreshGeneration
    refreshTask = Task { [weak self] in
      guard let self else { return }
      var succeeded = false
      do {
        guard let connection = try KeyboardWebDAVConnection.read() else { throw KeyboardWebDAVError.incompleteSync }
        let client = try KeyboardWebDAVClient(connection: connection)
        let cached = KeyboardRemoteCache.read(for: history)
        let result = try await client.fetch(history: history, cached: cached)
        try Task.checkCancellation()
        if let current = try? KeyboardHistory.read(), current.revision == result.revision,
           current.connectionID == result.connectionID, hasFullAccess, result.fetchedAt != cached?.fetchedAt {
          try KeyboardHistory.write(result, to: "remote.json")
        }
        refreshStatus = nil
        succeeded = true
      } catch {
        guard !Task.isCancelled else { return }
        refreshStatus = localized("同步失败")
        feedback.failure()
      }
      guard generation == refreshGeneration else { return }
      refreshTask = nil
      refreshKey.setLoading(false)
      table.refreshControl?.endRefreshing()
      showHistory(try? KeyboardHistory.read())
      if succeeded, manual {
        showTemporaryStatus(localized("已同步"), color: KeyboardTheme.success, duration: 1_200_000_000)
      }
    }
  }

  override func viewWillLayoutSubviews() {
    super.viewWillLayoutSubviews()
    inputModeButton.isHidden = !needsInputModeSwitchKey
  }

  private func clearCopyStatus() {
    statusResetTask?.cancel()
    statusResetTask = nil
    copyStatus = nil
    copyStatusColor = nil
  }

  private func showTemporaryStatus(_ message: String, color: UIColor, duration: UInt64 = 1_400_000_000) {
    statusResetTask?.cancel()
    copyStatus = message
    copyStatusColor = color
    updatePanel()
    statusResetTask = Task { [weak self] in
      try? await Task.sleep(nanoseconds: duration)
      guard !Task.isCancelled, let self else { return }
      self.copyStatus = nil
      self.copyStatusColor = nil
      self.updatePanel()
    }
  }

  private func updatePanel() {
    if let copyStatus {
      status.text = copyStatus
      status.textColor = copyStatusColor ?? KeyboardTheme.textSecondary
    } else if let refreshStatus {
      status.text = refreshStatus
      status.textColor = KeyboardTheme.textSecondary
    } else if let updatedAt {
      status.text = updatedAt.formatted(.relative(presentation: .named).locale(Locale(identifier: KeyboardLocale.language)))
      status.textColor = KeyboardTheme.textSecondary
    } else {
      status.text = "TieZ"
      status.textColor = KeyboardTheme.textMuted
    }
  }

  private func pin(_ content: UIView, to parent: UIView, inset: CGFloat = 0) {
    content.translatesAutoresizingMaskIntoConstraints = false
    NSLayoutConstraint.activate([
      content.topAnchor.constraint(equalTo: parent.topAnchor, constant: inset),
      content.leadingAnchor.constraint(equalTo: parent.leadingAnchor, constant: inset),
      content.trailingAnchor.constraint(equalTo: parent.trailingAnchor, constant: -inset),
      content.bottomAnchor.constraint(equalTo: parent.bottomAnchor, constant: -inset),
    ])
  }

  func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { items.count }

  func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
    let cell = tableView.dequeueReusableCell(withIdentifier: HistoryCell.id, for: indexPath) as! HistoryCell
    let item = items[indexPath.row]
    let time = item.timestamp.map {
      Date(timeIntervalSince1970: $0 / 1000).formatted(.relative(presentation: .named).locale(Locale(identifier: KeyboardLocale.language)))
    }
    let pinTag: String? = item.isPinned == true ? localized("已固定") : nil
    let displaySource = item.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
      ? (item.preview ?? "")
      : item.text
    let text = String(displaySource.prefix(200))
      .replacingOccurrences(of: "\r\n", with: " ")
      .replacingOccurrences(of: "\n", with: " ")
      .trimmingCharacters(in: .whitespacesAndNewlines)
    let looksLikeCode: Bool
    if item.kind == .text, let regex = Self.codeRegex {
      let range = NSRange(text.startIndex..<text.endIndex, in: text)
      looksLikeCode = regex.firstMatch(in: text, options: [], range: range) != nil
    } else {
      looksLikeCode = false
    }

    cell.title.font = looksLikeCode ? KeyboardTheme.code : KeyboardTheme.body
    cell.thumb.isHidden = true
    cell.imagePlaceholder.isHidden = true

    switch item.kind {
    case .image:
      cell.title.text = localized("图片")
      cell.meta.text = [pinTag, localized("点按复制后粘贴"), time].compactMap { $0 }.joined(separator: " · ")
      cell.meta.isHidden = false
      if let image = cachedThumbnail(for: item) {
        cell.thumb.image = image
        cell.thumb.isHidden = false
      } else {
        cell.imagePlaceholder.isHidden = false
        loadThumbnailAsync(for: item)
      }
      cell.accessibilityHint = localized("复制图片，再在输入框粘贴")
    case .text, .richText:
      cell.title.text = text.isEmpty ? localized("带格式内容") : text
      let kindTag: String? = item.text.isEmpty
        ? (item.kind == .richText ? localized("长富文本") : localized("长文本"))
        : (looksLikeCode ? localized("代码") : (item.kind == .richText ? localized("富文本") : nil))
      let metaText = [pinTag, kindTag, time].compactMap { $0 }.joined(separator: " · ")
      cell.meta.text = metaText
      cell.meta.isHidden = metaText.isEmpty
      cell.accessibilityHint = localized("插入到当前输入框")
    }
    cell.accessibilityTraits.insert(.button)
    return cell
  }

  private func thumbnailKey(for item: KeyboardClipboardItem) -> String? {
    guard let source = item.image, source.contains(",") else { return nil }
    return item.blobHash ?? String(source.prefix(96))
  }

  private func cachedThumbnail(for item: KeyboardClipboardItem) -> UIImage? {
    guard let key = thumbnailKey(for: item) else { return nil }
    return thumbnails.object(forKey: key as NSString)
  }

  /// Downsamples inline data-URL images off the main thread using ImageIO so
  /// full-resolution bitmaps are never allocated inside the keyboard's tight Jetsam budget.
  private func loadThumbnailAsync(for item: KeyboardClipboardItem) {
    guard let source = item.image,
          let key = thumbnailKey(for: item),
          thumbnails.object(forKey: key as NSString) == nil,
          !pendingThumbnailKeys.contains(key) else { return }

    pendingThumbnailKeys.insert(key)
    let task = Task.detached(priority: .utility) { () -> UIImage? in
      guard let comma = source.firstIndex(of: ","),
            let data = Data(base64Encoded: String(source[source.index(after: comma)...])) else {
        return nil
      }
      let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceThumbnailMaxPixelSize: 120,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceShouldCacheImmediately: true,
      ]
      guard let imageSource = CGImageSourceCreateWithData(data as CFData, nil),
            let cgImage = CGImageSourceCreateThumbnailAtIndex(imageSource, 0, options as CFDictionary) else {
        return nil
      }
      return UIImage(cgImage: cgImage)
    }

    thumbnailTasks[key] = Task { [weak self] in
      let decoded = await task.value
      guard let self, !Task.isCancelled else { return }
      self.pendingThumbnailKeys.remove(key)
      self.thumbnailTasks.removeValue(forKey: key)
      guard let decoded else { return }
      let cost = Int(decoded.size.width * decoded.size.height * decoded.scale * decoded.scale * 4)
      self.thumbnails.setObject(decoded, forKey: key as NSString, cost: max(cost, 1))
      if let visible = self.table.indexPathsForVisibleRows {
        let matching = visible.filter {
          $0.row < self.items.count && self.thumbnailKey(for: self.items[$0.row]) == key
        }
        if !matching.isEmpty {
          self.table.reloadRows(at: matching, with: .none)
        }
      }
    }
  }

  func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
    tableView.deselectRow(at: indexPath, animated: true)
    copyTask?.cancel()
    copyTask = nil
    clearCopyStatus()
    let item = items[indexPath.row]
    guard let history = try? KeyboardHistory.read(), contains(item, in: history) else {
      showHistory(try? KeyboardHistory.read())
      return
    }
    // A keyboard can only type a string into the field. Formatted text is
    // inserted as its plain words; a picture still has to be pasted.
    if item.kind != .image, !item.text.isEmpty {
      textDocumentProxy.insertText(item.text)
      feedback.success()
      showTemporaryStatus(localized("已输入"), color: KeyboardTheme.success, duration: 1_100_000_000)
    } else {
      copy(item, history: history)
    }
  }

  private func contains(_ item: KeyboardClipboardItem, in history: KeyboardHistory) -> Bool {
    (KeyboardRemoteCache.read(for: history)?.items ?? history.items).contains(item)
  }

  private func copy(_ item: KeyboardClipboardItem, history: KeyboardHistory) {
    guard hasFullAccess else {
      showTemporaryStatus(localized("请开启完全访问"), color: KeyboardTheme.textSecondary)
      return
    }
    let inline = item.kind == .image ? item.image : item.html
    let hasContentBlob = item.kind != .image && !(item.contentBlobHash ?? "").isEmpty
    guard inline != nil || history.connectionID != nil else {
      showTemporaryStatus(localized("请开启键盘自动拉取"), color: KeyboardTheme.textSecondary)
      return
    }
    copyStatus = item.kind == .image ? localized("准备图片…") : localized("准备内容…")
    copyStatusColor = KeyboardTheme.textSecondary
    updatePanel()
    copyTask = Task { [weak self] in
      guard let self else { return }
      do {
        if hasContentBlob, let contentHash = item.contentBlobHash {
          guard let connection = try KeyboardWebDAVConnection.read(), connection.id == history.connectionID else {
            throw KeyboardWebDAVError.incompleteSync
          }
          let plain = try await KeyboardWebDAVClient(connection: connection).fetchContentText(hash: contentHash)
          try Task.checkCancellation()
          if let current = try? KeyboardHistory.read(), current.revision == history.revision,
             contains(item, in: current) {
            textDocumentProxy.insertText(plain)
            feedback.success()
            showTemporaryStatus(localized("已输入"), color: KeyboardTheme.success, duration: 1_100_000_000)
          } else {
            showTemporaryStatus(localized("记录已更新"), color: KeyboardTheme.textSecondary)
            showHistory(try? KeyboardHistory.read())
          }
          copyTask = nil
          return
        }
        let content: Data
        if let inline {
          content = Data(inline.utf8)
        } else {
          guard let connection = try KeyboardWebDAVConnection.read(), connection.id == history.connectionID else {
            throw KeyboardWebDAVError.incompleteSync
          }
          content = try await KeyboardWebDAVClient(connection: connection).fetchAsset(for: item)
        }
        try Task.checkCancellation()
        let values = try KeyboardPasteboardPayload.representations(for: item, content: content)
        if let current = try? KeyboardHistory.read(), current.revision == history.revision,
           hasFullAccess, contains(item, in: current) {
          UIPasteboard.general.setItems([values], options: [.localOnly: true])
          feedback.success()
          showTemporaryStatus(localized("已复制，请粘贴"), color: KeyboardTheme.accent, duration: 2_400_000_000)
          UIAccessibility.post(notification: .announcement, argument: localized("已复制，在输入框粘贴"))
        } else {
          showTemporaryStatus(localized("记录已更新"), color: KeyboardTheme.textSecondary)
          showHistory(try? KeyboardHistory.read())
        }
      } catch KeyboardWebDAVError.assetTooLarge {
        guard !Task.isCancelled else { return }
        feedback.failure()
        showTemporaryStatus(localized("内容过大"), color: KeyboardTheme.textSecondary)
      } catch {
        guard !Task.isCancelled else { return }
        feedback.failure()
        showTemporaryStatus(localized("复制失败"), color: KeyboardTheme.textSecondary)
      }
      copyTask = nil
    }
  }
}
