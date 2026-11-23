import UIKit

/// Colour roles and sizes from the app's design language (DESIGN-LANGUAGE §2–4).
enum KeyboardTheme {
  private static func dynamic(_ light: UInt32, _ dark: UInt32, alpha: CGFloat = 1) -> UIColor {
    UIColor { trait in
      let hex = trait.userInterfaceStyle == .dark ? dark : light
      return UIColor(red: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255,
                     blue: CGFloat(hex & 0xff) / 255, alpha: alpha)
    }
  }

  static let window = dynamic(0xf6f6f6, 0x1e1e1e)
  static let panel = dynamic(0xffffff, 0x282828)
  static let textPrimary = dynamic(0x1d1d1f, 0xf2f2f7)
  static let textSecondary = dynamic(0x636368, 0xaeaeb2)
  static let textMuted = dynamic(0x6f6f73, 0x8e8e93)
  static let line = UIColor { $0.userInterfaceStyle == .dark ? UIColor(white: 1, alpha: 0.08) : UIColor(white: 0, alpha: 0.08) }
  static let fill = UIColor { $0.userInterfaceStyle == .dark ? UIColor(white: 1, alpha: 0.08) : UIColor(white: 0, alpha: 0.05) }
  /// Keys sit on the window colour like the system keyboard's keys.
  static let key = dynamic(0xffffff, 0x3a3a3c)
  static let keyPressed = dynamic(0xd1d1d6, 0x2a2a2c)

  static let listRadius: CGFloat = 12
  static let keyRadius: CGFloat = 8
  static let body = UIFont.systemFont(ofSize: 16)
  static let meta = UIFont.systemFont(ofSize: 13)
  static let code = UIFont.monospacedSystemFont(ofSize: 14, weight: .regular)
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

/// One record: content on up to two lines, then one muted meta line;
/// an image shows as a thumbnail on the right. Same as the app's 记录 rows.
final class HistoryCell: UITableViewCell {
  static let id = "history"
  let title = UILabel()
  let meta = UILabel()
  let thumb = UIImageView()

  override init(style: UITableViewCell.CellStyle, reuseIdentifier: String?) {
    super.init(style: style, reuseIdentifier: reuseIdentifier)
    backgroundColor = KeyboardTheme.panel
    let pressed = UIView()
    pressed.backgroundColor = KeyboardTheme.fill
    selectedBackgroundView = pressed

    title.numberOfLines = 2
    title.textColor = KeyboardTheme.textPrimary
    meta.font = KeyboardTheme.meta
    meta.textColor = KeyboardTheme.textMuted
    thumb.contentMode = .scaleAspectFill
    thumb.clipsToBounds = true
    thumb.layer.cornerRadius = 6
    thumb.backgroundColor = KeyboardTheme.fill

    let text = UIStackView(arrangedSubviews: [title, meta])
    text.axis = .vertical
    text.spacing = 3
    let row = UIStackView(arrangedSubviews: [text, thumb])
    row.alignment = .center
    row.spacing = 12
    row.translatesAutoresizingMaskIntoConstraints = false
    contentView.addSubview(row)
    NSLayoutConstraint.activate([
      row.topAnchor.constraint(equalTo: contentView.topAnchor, constant: 10),
      row.bottomAnchor.constraint(equalTo: contentView.bottomAnchor, constant: -10),
      row.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 14),
      row.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -14),
      thumb.widthAnchor.constraint(equalToConstant: 40),
      thumb.heightAnchor.constraint(equalToConstant: 40),
    ])
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }
}

/// Empty, offline and Full Access states: a short title and one line of help.
final class KeyboardMessageView: UIView {
  let title = UILabel()
  let detail = UILabel()

  override init(frame: CGRect) {
    super.init(frame: frame)
    title.font = .systemFont(ofSize: 16, weight: .semibold)
    title.textColor = KeyboardTheme.textPrimary
    detail.font = KeyboardTheme.meta
    detail.textColor = KeyboardTheme.textSecondary
    for label in [title, detail] {
      label.textAlignment = .center
      label.numberOfLines = 0
      label.adjustsFontForContentSizeCategory = true
    }
    let stack = UIStackView(arrangedSubviews: [title, detail])
    stack.axis = .vertical
    stack.spacing = 6
    stack.translatesAutoresizingMaskIntoConstraints = false
    addSubview(stack)
    NSLayoutConstraint.activate([
      stack.centerYAnchor.constraint(equalTo: centerYAnchor),
      stack.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 28),
      stack.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -28),
    ])
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  func show(_ title: String, _ detail: String) {
    self.title.text = title
    self.detail.text = detail
    accessibilityLabel = "\(title)。\(detail)"
    isAccessibilityElement = true
  }
}
