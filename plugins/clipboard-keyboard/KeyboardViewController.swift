import UIKit

final class KeyboardViewController: UIInputViewController, UITableViewDataSource, UITableViewDelegate {
  private let table = UITableView(frame: .zero, style: .insetGrouped)
  private let status = UILabel()
  private let emptyMessage = KeyboardMessageView()
  private let feedback = KeyboardFeedback()
  private var thumbnails: [String: UIImage] = [:]
  private let letterKeys = UIStackView()
  private var letterButtons: [UIButton] = []
  private var items: [KeyboardClipboardItem] = []
  private var updatedAt: Date?
  private var refreshTask: Task<Void, Never>?
  private var refreshStatus: String?
  private var copyTask: Task<Void, Never>?
  private var copyStatus: String?
  private var showingLetters = false
  private var shifted = false
  private lazy var inputModeButton = button(symbol: "globe", label: "切换键盘")
  private lazy var panelButton = button(title: "ABC", label: "英文字母键盘")

  override func loadView() {
    // A keyboard-style input view that opts in to the system click sound.
    inputView = ClickInputView(frame: .zero, inputViewStyle: .keyboard)
    view = inputView
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    // Clear, so the system keyboard backdrop shows through and the TieZ
    // keyboard blends with the system bar below it.
    view.backgroundColor = .clear
    feedback.enabled = { [weak self] in self?.hasFullAccess ?? false }

    inputModeButton.addTarget(self, action: #selector(handleInputModeList(from:with:)), for: .allTouchEvents)
    inputModeButton.addAction(UIAction { [weak self] _ in self?.feedback.key() }, for: .touchUpInside)
    panelButton.addAction(UIAction { [weak self] _ in
      self?.feedback.key()
      self?.switchPanel()
    }, for: .touchUpInside)
    let delete = button(symbol: "delete.left", label: "删除")
    delete.addAction(UIAction { [weak self] _ in
      self?.feedback.key()
      self?.textDocumentProxy.deleteBackward()
    }, for: .touchUpInside)

    status.font = KeyboardTheme.meta
    status.adjustsFontForContentSizeCategory = true
    status.textColor = KeyboardTheme.textMuted
    status.textAlignment = .center
    status.adjustsFontSizeToFitWidth = true
    status.setContentHuggingPriority(.defaultLow, for: .horizontal)
    status.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
    let toolbar = UIStackView(arrangedSubviews: [inputModeButton, panelButton, status, delete])
    toolbar.spacing = 6
    toolbar.isLayoutMarginsRelativeArrangement = true
    toolbar.directionalLayoutMargins = .init(top: 0, leading: 8, bottom: 0, trailing: 8)
    toolbar.heightAnchor.constraint(equalToConstant: 40).isActive = true
    for key in [inputModeButton, panelButton, delete] {
      let width = key.widthAnchor.constraint(equalToConstant: 52)
      width.priority = .defaultHigh
      width.isActive = true
    }
    let swappablePanel = UIView()
    swappablePanel.addSubview(table)
    swappablePanel.addSubview(letterKeys)

    // Inset grouped like the app's 记录 list, with tighter margins for the
    // keyboard's height.
    table.backgroundColor = .clear
    table.alwaysBounceVertical = true
    table.rowHeight = UITableView.automaticDimension
    table.estimatedRowHeight = 60
    table.separatorColor = KeyboardTheme.line
    table.separatorInset = .init(top: 0, left: 14, bottom: 0, right: 0)
    table.directionalLayoutMargins = .init(top: 0, leading: 8, bottom: 0, trailing: 8)
    table.sectionHeaderTopPadding = 0
    table.sectionHeaderHeight = 4
    table.sectionFooterHeight = 8
    table.dataSource = self
    table.delegate = self
    table.register(HistoryCell.self, forCellReuseIdentifier: HistoryCell.id)
    let refresh = UIRefreshControl()
    refresh.addAction(UIAction { [weak self] _ in
      self?.feedback.key()
      self?.refreshHistory()
    }, for: .valueChanged)
    table.refreshControl = refresh
    configureLetterKeys()

    let layout = UIStackView(arrangedSubviews: [toolbar, swappablePanel])
    layout.axis = .vertical
    layout.spacing = 2
    view.addSubview(layout)
    pin(layout, to: view, inset: 4)
    pin(table, to: swappablePanel)
    pin(letterKeys, to: swappablePanel, inset: 4)
    let height = view.heightAnchor.constraint(equalToConstant: 264)
    height.priority = .defaultHigh
    height.isActive = true
    updatePanel()
  }

  override func viewWillAppear(_ animated: Bool) {
    super.viewWillAppear(animated)
    showingLetters = false
    shifted = false
    refreshStatus = nil
    copyStatus = nil
    updateLetterLabels()
    showHistory(try? KeyboardHistory.read())
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    feedback.prepare()
    refreshHistory()
  }

  override func viewWillDisappear(_ animated: Bool) {
    super.viewWillDisappear(animated)
    refreshTask?.cancel()
    refreshTask = nil
    copyTask?.cancel()
    copyTask = nil
    table.refreshControl?.endRefreshing()
  }

  private func showHistory(_ history: KeyboardHistory?) {
    let remote = history.flatMap { KeyboardRemoteCache.read(for: $0) }
    items = remote?.items ?? history?.items ?? []
    updatedAt = remote?.fetchedAt ?? history?.updatedAt
    if history == nil {
      emptyMessage.show("还没有开启键盘历史", "在 TieZ 的「设置 → 剪贴板键盘」里打开")
    } else if history?.connectionID == nil {
      emptyMessage.show("还没有记录", "在 TieZ 设置里开启「键盘自动拉取」，或打开 TieZ 记录页拉取一次")
    } else if !hasFullAccess {
      emptyMessage.show("需要「允许完全访问」", "在系统设置 → 通用 → 键盘 → 键盘 → TieZ 剪贴板中打开，才能从 WebDAV 拉取")
    } else if refreshStatus != nil, refreshStatus != "正在拉取…" {
      emptyMessage.show("暂时连不上 WebDAV", "检查网络后下拉重试")
    } else {
      emptyMessage.show("暂无已同步的记录", "电脑上复制的内容会出现在这里")
    }
    table.backgroundView = items.isEmpty ? emptyMessage : nil
    table.refreshControl?.isEnabled = history?.connectionID != nil && hasFullAccess
    table.reloadData()
    updatePanel()
  }

  private func refreshHistory() {
    guard refreshTask == nil else { return }
    if copyTask == nil { copyStatus = nil }
    let storedHistory = try? KeyboardHistory.read()
    guard let history = storedHistory, history.connectionID != nil, hasFullAccess else {
      table.refreshControl?.endRefreshing()
      refreshStatus = storedHistory?.connectionID == nil ? nil : "开启完全访问后可自动拉取"
      showHistory(storedHistory)
      return
    }

    refreshStatus = "正在拉取…"
    updatePanel()
    refreshTask = Task { [weak self] in
      guard let self else { return }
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
      } catch {
        guard !Task.isCancelled else { return }
        refreshStatus = "拉取失败 · 显示缓存"
        feedback.failure()
      }
      refreshTask = nil
      table.refreshControl?.endRefreshing()
      showHistory(try? KeyboardHistory.read())
    }
  }

  override func viewWillLayoutSubviews() {
    super.viewWillLayoutSubviews()
    inputModeButton.isHidden = !needsInputModeSwitchKey
  }

  private func switchPanel() {
    showingLetters.toggle()
    updatePanel()
  }

  private func updatePanel() {
    table.isHidden = showingLetters
    letterKeys.isHidden = !showingLetters
    panelButton.configuration?.title = showingLetters ? "剪贴板" : "ABC"
    panelButton.accessibilityLabel = showingLetters ? "剪贴板历史" : "英文字母键盘"
    if showingLetters {
      status.text = "TieZ 英文"
    } else if let copyStatus {
      status.text = copyStatus
    } else if let refreshStatus {
      status.text = refreshStatus
    } else if let updatedAt {
      status.text = "同步于 \(updatedAt.formatted(.relative(presentation: .named)))"
    } else {
      status.text = "TieZ 剪贴板"
    }
  }

  private func configureLetterKeys() {
    letterKeys.axis = .vertical
    letterKeys.distribution = .fillEqually
    letterKeys.spacing = 4
    for letters in ["qwertyuiop", "asdfghjkl", "zxcvbnm"] {
      let keys = letters.map { character -> UIButton in
        let letter = String(character)
        let key = button(title: letter)
        key.addAction(UIAction { [weak self] _ in
          self?.feedback.key()
          self?.typeLetter(letter)
        }, for: .touchUpInside)
        letterButtons.append(key)
        return key
      }
      let row = UIStackView(arrangedSubviews: keys)
      row.distribution = .fillEqually
      row.spacing = 4
      letterKeys.addArrangedSubview(row)
    }
    let shift = button(symbol: "shift", label: "切换大小写")
    shift.addAction(UIAction { [weak self] _ in
      self?.feedback.key()
      self?.shifted.toggle()
      self?.updateLetterLabels()
    }, for: .touchUpInside)
    let space = button(title: "空格")
    space.addAction(UIAction { [weak self] _ in
      self?.feedback.key()
      self?.textDocumentProxy.insertText(" ")
    }, for: .touchUpInside)
    let enter = button(symbol: "return", label: "换行")
    enter.addAction(UIAction { [weak self] _ in
      self?.feedback.key()
      self?.textDocumentProxy.insertText("\n")
    }, for: .touchUpInside)
    let bottom = UIStackView(arrangedSubviews: [shift, space, enter])
    bottom.spacing = 4
    shift.widthAnchor.constraint(equalToConstant: 54).isActive = true
    enter.widthAnchor.constraint(equalTo: shift.widthAnchor).isActive = true
    letterKeys.addArrangedSubview(bottom)
  }

  private func updateLetterLabels() {
    for (key, letter) in zip(letterButtons, "qwertyuiopasdfghjklzxcvbnm") {
      key.configuration?.title = shifted ? letter.uppercased() : String(letter)
    }
  }

  private func typeLetter(_ letter: String) {
    textDocumentProxy.insertText(shifted ? letter.uppercased() : letter)
    if shifted {
      shifted = false
      updateLetterLabels()
    }
  }

  private func button(title: String? = nil, symbol: String? = nil, label: String? = nil) -> UIButton {
    var configuration = UIButton.Configuration.filled()
    configuration.title = title
    configuration.image = symbol.flatMap {
      UIImage(systemName: $0, withConfiguration: UIImage.SymbolConfiguration(pointSize: 16, weight: .regular))
    }
    configuration.baseForegroundColor = KeyboardTheme.textPrimary
    configuration.background.cornerRadius = KeyboardTheme.keyRadius
    configuration.cornerStyle = .fixed
    configuration.contentInsets = .init(top: 2, leading: 2, bottom: 2, trailing: 2)
    configuration.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
      var attributes = attributes
      attributes.font = .systemFont(ofSize: 17)
      return attributes
    }
    let button = UIButton(configuration: configuration)
    // Keys look like system keys: a solid key colour that darkens while held.
    button.configurationUpdateHandler = { button in
      button.configuration?.background.backgroundColor = button.isHighlighted ? KeyboardTheme.keyPressed : KeyboardTheme.key
    }
    button.layer.shadowColor = UIColor.black.cgColor
    button.layer.shadowOpacity = 0.12
    button.layer.shadowOffset = CGSize(width: 0, height: 1)
    button.layer.shadowRadius = 0
    button.accessibilityLabel = label
    return button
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
      Date(timeIntervalSince1970: $0 / 1000).formatted(.relative(presentation: .named))
    }
    let text = String(item.text.prefix(200)).replacingOccurrences(of: "\n", with: " ")
    let looksLikeCode = item.kind == .text && text.range(of: #"^\s*[$>#]|[{};]|^\s*(npm|git|cd|sudo) "#, options: .regularExpression) != nil
    cell.title.font = looksLikeCode ? KeyboardTheme.code : KeyboardTheme.body
    cell.thumb.isHidden = true
    switch item.kind {
    case .text:
      cell.title.text = text
      cell.meta.text = time
      cell.meta.isHidden = time == nil
      cell.accessibilityHint = "插入到当前输入框"
    case .image:
      cell.meta.isHidden = false
      cell.title.text = "图片"
      cell.meta.text = ["点按复制，再粘贴", time].compactMap { $0 }.joined(separator: " · ")
      if let image = thumbnail(for: item) {
        cell.thumb.image = image
        cell.thumb.isHidden = false
      }
      cell.accessibilityHint = "复制图片，然后在当前输入框粘贴"
    case .richText:
      cell.meta.isHidden = false
      cell.title.text = text.isEmpty ? "带格式内容" : text
      cell.meta.text = ["带格式 · 点按复制，再粘贴", time].compactMap { $0 }.joined(separator: " · ")
      cell.accessibilityHint = "复制带格式内容，然后在当前输入框粘贴"
    }
    cell.accessibilityTraits.insert(.button)
    return cell
  }

  // Keep the list close under the toolbar (no tall grouped-list header).
  func tableView(_ tableView: UITableView, heightForHeaderInSection section: Int) -> CGFloat { 4 }
  func tableView(_ tableView: UITableView, viewForHeaderInSection section: Int) -> UIView? { UIView() }
  func tableView(_ tableView: UITableView, heightForFooterInSection section: Int) -> CGFloat { 8 }
  func tableView(_ tableView: UITableView, viewForFooterInSection section: Int) -> UIView? { UIView() }

  /// Small preview for an image that is stored inline (data URL), cached.
  private func thumbnail(for item: KeyboardClipboardItem) -> UIImage? {
    guard let source = item.image, let comma = source.firstIndex(of: ",") else { return nil }
    let key = item.blobHash ?? String(source.prefix(96))
    if let cached = thumbnails[key] { return cached }
    guard let data = Data(base64Encoded: String(source[source.index(after: comma)...])),
          let image = UIImage(data: data)?.preparingThumbnail(of: CGSize(width: 120, height: 120)) else { return nil }
    thumbnails[key] = image
    return image
  }

  func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
    tableView.deselectRow(at: indexPath, animated: true)
    copyTask?.cancel()
    copyTask = nil
    copyStatus = nil
    let item = items[indexPath.row]
    guard let history = try? KeyboardHistory.read(), contains(item, in: history) else {
      showHistory(try? KeyboardHistory.read())
      return
    }
    if item.kind == .text {
      textDocumentProxy.insertText(item.text)
      feedback.success()
      updatePanel()
    } else {
      copy(item, history: history)
    }
  }

  private func contains(_ item: KeyboardClipboardItem, in history: KeyboardHistory) -> Bool {
    (KeyboardRemoteCache.read(for: history)?.items ?? history.items).contains(item)
  }

  private func copy(_ item: KeyboardClipboardItem, history: KeyboardHistory) {
    guard hasFullAccess else {
      copyStatus = "请开启完全访问"
      updatePanel()
      return
    }
    let inline = item.kind == .image ? item.image : item.html
    guard inline != nil || history.connectionID != nil else {
      copyStatus = "请开启键盘自动拉取"
      updatePanel()
      return
    }
    copyStatus = item.kind == .image ? "正在准备图片…" : "正在准备富文本…"
    updatePanel()
    copyTask = Task { [weak self] in
      guard let self else { return }
      do {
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
          copyStatus = "已复制，请粘贴"
          UIAccessibility.post(notification: .announcement, argument: "已复制，在输入框粘贴")
        } else {
          copyStatus = "记录已更新 · 请重新选择"
          showHistory(try? KeyboardHistory.read())
        }
      } catch KeyboardWebDAVError.assetTooLarge {
        guard !Task.isCancelled else { return }
        copyStatus = "内容过大 · 请在 TieZ 中查看"
        feedback.failure()
      } catch {
        guard !Task.isCancelled else { return }
        copyStatus = "复制失败 · 请重试"
        feedback.failure()
      }
      copyTask = nil
      updatePanel()
    }
  }
}
