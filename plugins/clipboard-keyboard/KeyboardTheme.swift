import UIKit

/// Minimal, transparent palette that lets the native iOS keyboard backdrop
/// show through untouched in Light, Dark, and Liquid Glass appearances.
enum KeyboardTheme {
  static let textPrimary = UIColor.label
  static let textSecondary = UIColor.secondaryLabel
  static let textMuted = UIColor.tertiaryLabel
  static let accent = UIColor.systemBlue
  static let success = UIColor.systemGreen

  static let fill = UIColor {
    $0.userInterfaceStyle == .dark ? UIColor(white: 1, alpha: 0.10) : UIColor(white: 0, alpha: 0.06)
  }
  static let line = UIColor {
    $0.userInterfaceStyle == .dark ? UIColor(white: 1, alpha: 0.12) : UIColor(white: 0, alpha: 0.10)
  }

  static let body = UIFont.systemFont(ofSize: 15, weight: .regular)
  static let meta = UIFont.systemFont(ofSize: 12, weight: .regular)
  static let code = UIFont.monospacedSystemFont(ofSize: 13.5, weight: .regular)
}

/// Keyboard click sound: the input view must opt in for
/// `UIDevice.playInputClick()` to sound (when the user has clicks on).
final class ClickInputView: UIInputView, UIInputViewAudioFeedback {
  var enableInputClicksWhenVisible: Bool { true }
}

/// Haptics. iOS only lets a keyboard use feedback generators when it has
/// Full Access; without it these do nothing.
final class KeyboardFeedback {
  private let impact = UIImpactFeedbackGenerator(style: .light)
  private let notify = UINotificationFeedbackGenerator()
  var enabled: () -> Bool = { false }

  func prepare() {
    guard enabled() else { return }
    impact.prepare()
  }

  /// Key press: click sound always, a light tap with Full Access.
  func key() {
    UIDevice.current.playInputClick()
    if enabled() { impact.impactOccurred() }
  }

  func success() {
    UIDevice.current.playInputClick()
    if enabled() { notify.notificationOccurred(.success) }
  }

  func failure() {
    if enabled() { notify.notificationOccurred(.error) }
  }
}

/// Clean icon-only toolbar button with no background fill.
final class IconKeyButton: UIButton {
  private let symbolName: String
  private let symbolSize: CGFloat
  private var isLoading = false

  init(symbol: String, pointSize: CGFloat = 17, accessibility: String) {
    symbolName = symbol
    symbolSize = pointSize
    super.init(frame: .zero)
    applyConfiguration()
    configurationUpdateHandler = { button in
      button.alpha = button.isHighlighted ? 0.35 : 1
    }
    backgroundColor = .clear
    isOpaque = false
    accessibilityLabel = accessibility
  }

  func setLoading(_ loading: Bool) {
    guard isLoading != loading else { return }
    isLoading = loading
    isUserInteractionEnabled = !loading
    applyConfiguration()
  }

  private func applyConfiguration() {
    var config = UIButton.Configuration.plain()
    config.baseForegroundColor = KeyboardTheme.textPrimary
    config.background.backgroundColor = .clear
    config.contentInsets = .zero
    // Mutating `configuration?.showsActivityIndicator` in place does nothing;
    // reassign a full configuration so the spinner actually appears.
    config.showsActivityIndicator = isLoading
    config.image = isLoading
      ? nil
      : UIImage(
        systemName: symbolName,
        withConfiguration: UIImage.SymbolConfiguration(pointSize: symbolSize, weight: .regular)
      )
    configuration = config
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }
}

/// Transparent clipboard row sitting directly over the system keyboard backdrop.
final class HistoryCell: UITableViewCell {
  static let id = "history"
  let title = UILabel()
  let meta = UILabel()
  let thumb = UIImageView()
  let imagePlaceholder = UIView()

  override init(style: UITableViewCell.CellStyle, reuseIdentifier: String?) {
    super.init(style: style, reuseIdentifier: reuseIdentifier)
    selectionStyle = .none
    backgroundColor = .clear
    isOpaque = false
    contentView.backgroundColor = .clear
    contentView.isOpaque = false
    paint(.clear)

    layoutMargins = .zero
    preservesSuperviewLayoutMargins = false
    contentView.layoutMargins = .zero
    contentView.preservesSuperviewLayoutMargins = false

    title.numberOfLines = 2
    title.lineBreakMode = .byTruncatingTail
    title.textColor = KeyboardTheme.textPrimary
    title.font = KeyboardTheme.body

    meta.font = KeyboardTheme.meta
    meta.textColor = KeyboardTheme.textSecondary
    meta.lineBreakMode = .byTruncatingTail

    thumb.contentMode = .scaleAspectFill
    thumb.clipsToBounds = true
    thumb.layer.cornerRadius = 6
    thumb.layer.cornerCurve = .continuous
    thumb.backgroundColor = KeyboardTheme.fill
    thumb.translatesAutoresizingMaskIntoConstraints = false

    imagePlaceholder.backgroundColor = KeyboardTheme.fill
    imagePlaceholder.layer.cornerRadius = 6
    imagePlaceholder.layer.cornerCurve = .continuous
    imagePlaceholder.translatesAutoresizingMaskIntoConstraints = false
    let photoIcon = UIImageView(
      image: UIImage(systemName: "photo", withConfiguration: UIImage.SymbolConfiguration(pointSize: 15, weight: .regular))
    )
    photoIcon.tintColor = KeyboardTheme.textSecondary
    photoIcon.translatesAutoresizingMaskIntoConstraints = false
    imagePlaceholder.addSubview(photoIcon)
    NSLayoutConstraint.activate([
      photoIcon.centerXAnchor.constraint(equalTo: imagePlaceholder.centerXAnchor),
      photoIcon.centerYAnchor.constraint(equalTo: imagePlaceholder.centerYAnchor),
      imagePlaceholder.widthAnchor.constraint(equalToConstant: 38),
      imagePlaceholder.heightAnchor.constraint(equalToConstant: 38),
    ])
    imagePlaceholder.isHidden = true

    let textStack = UIStackView(arrangedSubviews: [title, meta])
    textStack.axis = .vertical
    textStack.spacing = 3

    let row = UIStackView(arrangedSubviews: [textStack, thumb, imagePlaceholder])
    row.axis = .horizontal
    row.alignment = .center
    row.spacing = 12
    row.translatesAutoresizingMaskIntoConstraints = false
    contentView.addSubview(row)

    NSLayoutConstraint.activate([
      row.topAnchor.constraint(equalTo: contentView.topAnchor, constant: 9),
      row.bottomAnchor.constraint(equalTo: contentView.bottomAnchor, constant: -9),
      row.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 16),
      row.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -16),
      thumb.widthAnchor.constraint(equalToConstant: 40),
      thumb.heightAnchor.constraint(equalToConstant: 40),
    ])
  }

  override func setHighlighted(_ highlighted: Bool, animated: Bool) {
    super.setHighlighted(highlighted, animated: animated)
    paint(highlighted ? KeyboardTheme.fill : .clear)
  }

  override func setSelected(_ selected: Bool, animated: Bool) {
    super.setSelected(selected, animated: animated)
    paint(selected ? KeyboardTheme.fill : .clear)
  }

  private func paint(_ color: UIColor) {
    if color == .clear {
      backgroundConfiguration = .clear()
    } else {
      var background = UIBackgroundConfiguration.listPlainCell()
      background.backgroundColor = color
      background.backgroundInsets = .zero
      background.cornerRadius = 0
      backgroundConfiguration = background
    }
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }
}

/// Empty, offline and Full Access states over the native keyboard backdrop.
final class KeyboardMessageView: UIView {
  private let iconView = UIImageView()
  let title = UILabel()
  let detail = UILabel()

  override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .clear
    isOpaque = false

    iconView.tintColor = KeyboardTheme.textSecondary
    iconView.contentMode = .scaleAspectFit

    title.font = .systemFont(ofSize: 15, weight: .semibold)
    title.textColor = KeyboardTheme.textPrimary
    detail.font = .systemFont(ofSize: 12.5, weight: .regular)
    detail.textColor = KeyboardTheme.textSecondary
    for label in [title, detail] {
      label.textAlignment = .center
      label.numberOfLines = 0
      label.adjustsFontForContentSizeCategory = true
    }

    let stack = UIStackView(arrangedSubviews: [iconView, title, detail])
    stack.axis = .vertical
    stack.alignment = .center
    stack.spacing = 6
    stack.setCustomSpacing(8, after: iconView)
    stack.translatesAutoresizingMaskIntoConstraints = false
    addSubview(stack)

    NSLayoutConstraint.activate([
      stack.centerYAnchor.constraint(equalTo: centerYAnchor, constant: -4),
      stack.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 28),
      stack.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -28),
    ])
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  func show(_ title: String, _ detail: String, symbol: String = "doc.on.clipboard") {
    iconView.image = UIImage(
      systemName: symbol,
      withConfiguration: UIImage.SymbolConfiguration(pointSize: 22, weight: .regular)
    )
    self.title.text = title
    self.detail.text = detail
    accessibilityLabel = "\(title)。\(detail)"
    isAccessibilityElement = true
  }
}
