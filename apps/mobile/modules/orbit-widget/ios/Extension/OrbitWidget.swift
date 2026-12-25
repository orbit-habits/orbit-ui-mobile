import AppIntents
import SwiftUI
import WidgetKit

extension OrbitEntry: TimelineEntry {}

struct OrbitProvider: TimelineProvider {
  private let timeline = WidgetTimeline()

  func placeholder(in context: Context) -> OrbitEntry {
    OrbitEntry(date: Date(), payload: nil, signedOut: false, colors: [:])
  }

  func getSnapshot(in context: Context, completion: @escaping (OrbitEntry) -> Void) {
    completion(timeline.readEntry())
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<OrbitEntry>) -> Void) {
    timeline.getTimeline { entry in
      completion(Timeline(entries: timeline.entries(for: entry), policy: entry.reloadPolicy))
    }
  }
}

// Geometry of the card, one point for one dp of the Android widget (widget_dimens.xml): a front of 72, rows of 50 and a footer.
// The footer is 44 high so that its refresh keeps a touch target of 44 points.
private let footerHeight: CGFloat = 44
private let rowHeight: CGFloat = 50
private let frontHeight: CGFloat = 72
private let orbitWidth: CGFloat = 62
private let orbitHeight: CGFloat = 35
private let checkSize: CGFloat = 44
private let primaryOrange = Color(red: 196 / 255, green: 83 / 255, blue: 15 / 255)

struct WidgetRowFit {
  let visible: Int
  let hidden: Int
}

// The same rule as the Android card: the row count comes from the real height. With a habit in front one row is not a list,
// so `minRows` is 2 and the footer states the habits that the list leaves out.
func widgetRowFit(height: CGFloat, rowCount: Int, front: CGFloat = 0, footer: CGFloat = footerHeight, minRows: Int = 1) -> WidgetRowFit {
  let fit = Int(max(0, height - footer - front) / rowHeight)
  let visible = fit >= minRows ? min(fit, rowCount) : 0
  return WidgetRowFit(visible: visible, hidden: rowCount - visible)
}

/// The refresh of the footer. It reloads the timeline, which reads the habits again.
struct RefreshOrbitIntent: AppIntent {
  static var title: LocalizedStringResource = "Refresh"

  func perform() async throws -> some IntentResult {
    WidgetCenter.shared.reloadTimelines(ofKind: "OrbitWidget")
    return .result()
  }
}

// Space Grotesk titles the card and Geist sets the rows, as in the app. Both files ship in the extension bundle.
private enum OrbitFont {
  static func display(_ size: CGFloat) -> Font { .custom("SpaceGrotesk-SemiBold", size: size, relativeTo: .body) }
  static func body(_ size: CGFloat) -> Font { .custom("Geist-Regular", size: size, relativeTo: .body) }
  static func label(_ size: CGFloat) -> Font { .custom("Geist-Regular", size: size, relativeTo: .caption) }
}

// The done mark of widget_status_done.xml: a disc with the check cut out of it. Drawn in a 20 by 20 viewport.
private struct DoneMark: Shape {
  func path(in rect: CGRect) -> Path {
    let scale = rect.width / 20
    func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x * scale, y: y * scale) }
    var path = Path()
    path.addEllipse(in: CGRect(x: 0, y: 0, width: 20 * scale, height: 20 * scale))
    path.addLines([point(4.2, 10.1), point(8.1, 14), point(15.8, 6.3), point(17.2, 7.7), point(8.1, 16.8), point(2.8, 11.5)])
    path.closeSubpath()
    return path
  }
}

// The overdue mark of widget_status_overdue.xml: a triangle, a stem and a dot, in a 20 by 20 viewport.
private struct OverdueTriangle: Shape {
  func path(in rect: CGRect) -> Path {
    let scale = rect.width / 20
    var path = Path()
    path.move(to: CGPoint(x: 10 * scale, y: 2.2 * scale))
    path.addLine(to: CGPoint(x: 18 * scale, y: 17 * scale))
    path.addLine(to: CGPoint(x: 2 * scale, y: 17 * scale))
    path.closeSubpath()
    return path
  }
}

private struct OverdueStem: Shape {
  func path(in rect: CGRect) -> Path {
    let scale = rect.width / 20
    var path = Path()
    path.move(to: CGPoint(x: 10 * scale, y: 7 * scale))
    path.addLine(to: CGPoint(x: 10 * scale, y: 11 * scale))
    return path
  }
}

private struct OverdueDot: Shape {
  func path(in rect: CGRect) -> Path {
    let scale = rect.width / 20
    return Path(ellipseIn: CGRect(x: 9 * scale, y: 12 * scale, width: 2 * scale, height: 2 * scale))
  }
}

private struct OverdueMark: View {
  let color: Color
  // widget_status_overdue.xml is 18 wide with a 20 unit viewport.
  private let size: CGFloat = 18

  var body: some View {
    let stroke = StrokeStyle(lineWidth: 1.7 * size / 20, lineCap: .round, lineJoin: .round)
    ZStack {
      OverdueTriangle().stroke(color, style: stroke)
      OverdueStem().stroke(color, style: stroke)
      OverdueDot().fill(color)
    }
    .frame(width: size, height: size)
  }
}

/// Orbit as the drawing shows it, as a still picture: the system does not animate a widget. The pictures ship in the extension
/// as `orbit-*@2x.png` and `@3x.png`: one for each theme, one asleep and one for the orange card.
private extension Image {
  /// A picture that ships loose in the extension bundle, found by name with its @2x and @3x files.
  init(orbitPicture name: String) {
    #if canImport(UIKit)
    self.init(uiImage: UIImage(named: name) ?? UIImage())
    #else
    self.init(nsImage: NSImage(named: name) ?? NSImage())
    #endif
  }
}

private struct OrbitFace: View {
  enum Mood { case awake, asleep, onOrange }
  let mood: Mood
  var compact = false
  @Environment(\.colorScheme) private var colorScheme

  private var name: String {
    let dark = colorScheme == .dark
    switch mood {
    case .awake: return dark ? "orbit-dark" : "orbit-light"
    case .asleep: return dark ? "orbit-asleep-dark" : "orbit-asleep-light"
    case .onOrange: return "orbit-orange"
    }
  }

  var body: some View {
    Image(orbitPicture: name)
      .resizable()
      .scaledToFit()
      .frame(width: compact ? orbitWidth * 0.85 : orbitWidth, height: compact ? orbitHeight * 0.85 : orbitHeight)
      .accessibilityHidden(true)
  }
}

/// The refresh glyph of widget_refresh_icon.xml, drawn in its 24 by 24 viewport.
private struct RefreshMark: Shape {
  func path(in rect: CGRect) -> Path {
    let k = rect.width / 24
    func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x * k, y: y * k) }
    var path = Path()
    path.move(to: p(17.65, 6.35))
    path.addCurve(to: p(12, 4), control1: p(16.2, 4.9), control2: p(14.21, 4))
    path.addCurve(to: p(4.01, 12), control1: p(7.58, 4), control2: p(4.01, 7.58))
    path.addCurve(to: p(12, 20), control1: p(4.01, 16.42), control2: p(7.58, 20))
    path.addCurve(to: p(19.73, 14), control1: p(15.73, 20), control2: p(18.84, 17.45))
    path.addLine(to: p(17.65, 14))
    path.addCurve(to: p(12, 18), control1: p(16.83, 16.33), control2: p(14.61, 18))
    path.addCurve(to: p(6, 12), control1: p(8.69, 18), control2: p(6, 15.31))
    path.addCurve(to: p(12, 6), control1: p(6, 8.69), control2: p(8.69, 6))
    path.addCurve(to: p(16.22, 7.78), control1: p(13.66, 6), control2: p(15.14, 6.69))
    path.addLine(to: p(13, 11))
    path.addLine(to: p(20, 11))
    path.addLine(to: p(20, 4))
    path.addLine(to: p(17.65, 6.35))
    path.closeSubpath()
    return path
  }
}

/// The large check of the habit in front: an orange disc with a white tick (widget_check_front.xml).
private struct FrontCheck: View {
  var body: some View {
    ZStack {
      Circle().fill(primaryOrange)
      Path { p in p.move(to: CGPoint(x: 13, y: 22.5)); p.addLine(to: CGPoint(x: 19.5, y: 29)); p.addLine(to: CGPoint(x: 31, y: 15)) }
        .stroke(Color.white, style: StrokeStyle(lineWidth: 2.8, lineCap: .round, lineJoin: .round))
    }
    .frame(width: checkSize, height: checkSize)
    .accessibilityHidden(true)
  }
}

private struct OrbitWidgetCard: View {
  let entry: OrbitEntry
  let size: CGSize
  @Environment(\.colorScheme) private var colorScheme

  private var language: String { entry.language }
  private var locale: Locale { Locale(identifier: language) }
  // The 2 by 2 Android widget is a small card: Orbit above, then the name. The small family is as narrow.
  private var compact: Bool { size.width <= 200 }
  private var front: WidgetFront { entry.signedOut ? .none : (entry.payload?.front ?? .none) }
  private var isDone: Bool { if case .done = front { return true } else { return false } }
  private var hasFront: Bool { if case .none = front { return false } else { return true } }
  private var mutedInk: Color { isDone ? .white : color("textMuted") }

  private func text(_ key: String) -> String {
    let code = language.hasPrefix("pt") ? "pt-BR" : "en"
    let bundle = Bundle.main.path(forResource: code, ofType: "lproj").flatMap(Bundle.init(path:)) ?? .main
    return bundle.localizedString(forKey: key, value: nil, table: nil)
  }

  private func color(_ role: String) -> Color {
    let mode = colorScheme == .dark ? "dark" : "light"
    let fallback = WidgetColorFallbacks.values["\(mode)_\(role)"] ?? "#000000"
    let hex = entry.colors["\(mode)_\(role)"] ?? fallback
    let rgb = UInt64(hex.dropFirst(), radix: 16) ?? 0
    return Color(red: Double((rgb >> 16) & 255) / 255, green: Double((rgb >> 8) & 255) / 255, blue: Double(rgb & 255) / 255)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if entry.signedOut {
        // No account: the whole card is Orbit asleep and one sentence, and it opens the app.
        frontRow(title: text("signIn"), note: nil, mood: .asleep, check: false, light: false)
      } else if isDone {
        frontRow(title: text("allClear"), note: doneNote, mood: .onOrange, check: false, light: true, refresh: !compact)
        if compact { footer }
      } else {
        frontView
        content
        footer
      }
    }
    .frame(width: size.width, height: size.height, alignment: compact && !entry.signedOut ? .top : .center)
  }

  private var doneNote: String? {
    if case .done(let tomorrow) = front, let tomorrow { return "\(text("tomorrow")): \(tomorrow)" }
    return nil
  }

  private var rows: [WidgetRow] {
    guard var rows = entry.payload?.rows else { return [] }
    if case .habit(let row) = front, let index = rows.firstIndex(where: { $0.id == row.id && $0.depth == 0 }) { rows.remove(at: index) }
    return rows
  }

  private var frontShownHeight: CGFloat {
    guard hasFront else { return 0 }
    return compact ? max(56, size.height - footerHeight) : min(frontHeight, max(56, size.height - footerHeight))
  }

  private var fit: WidgetRowFit {
    compact && hasFront ? WidgetRowFit(visible: 0, hidden: rows.count)
      : widgetRowFit(height: size.height, rowCount: rows.count, front: frontShownHeight, minRows: hasFront ? 2 : 1)
  }

  @ViewBuilder private var content: some View {
    if let payload = entry.payload {
      if payload.rows.isEmpty && !hasFront {
        message(text(payload.emptyKey))
      } else if fit.visible > 0 {
        list(payload)
      }
    } else {
      loadingSkeleton
    }
  }

  // The empty line and the signed out line share one style, as in the Android widget_empty_text.
  private func message(_ words: String) -> some View {
    Text(words).font(OrbitFont.body(15)).foregroundStyle(color("textPrimary"))
      .lineLimit(2).padding(.horizontal, 12)
      .frame(maxWidth: .infinity, minHeight: rowHeight, alignment: .leading)
  }

  @ViewBuilder private var frontView: some View {
    if case .habit(let row) = front {
      let time = row.habit.dueTime.map { widgetTime($0, uses24HourClock: entry.payload?.uses24HourClock ?? true, language: language) }
      frontRow(title: row.habit.title, note: time, mood: .awake, check: !compact, light: false)
    }
  }

  @ViewBuilder private func frontRow(title: String, note: String?, mood: OrbitFace.Mood, check: Bool, light: Bool, refresh: Bool = false) -> some View {
    let ink = light ? Color.white : color("textPrimary")
    let quiet = light ? Color.white : color("textMuted")
    if compact {
      VStack(alignment: .leading, spacing: 0) {
        OrbitFace(mood: mood, compact: true)
        Spacer(minLength: 6)
        Text(title).font(OrbitFont.display(15)).lineLimit(3).foregroundStyle(ink)
        if let note, !note.isEmpty { Text(note).font(OrbitFont.label(13)).lineLimit(2).foregroundStyle(quiet).padding(.top, 2) }
      }
      .padding(.horizontal, 12)
      .padding(.top, 10)
      .padding(.bottom, 4)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .accessibilityElement(children: .combine)
    } else {
      HStack(spacing: 16) {
        OrbitFace(mood: mood)
        VStack(alignment: .leading, spacing: 2) {
          Text(title).font(OrbitFont.display(17)).lineLimit(compact ? 3 : 2).foregroundStyle(ink)
          if let note, !note.isEmpty { Text(note).font(OrbitFont.label(13)).lineLimit(light ? 2 : 1).foregroundStyle(quiet) }
        }
        Spacer(minLength: 0)
        if check { FrontCheck() }
        if refresh { refreshButton(tint: .white) }
      }
      .padding(.horizontal, 12)
      .frame(maxWidth: .infinity, minHeight: frontHeight, maxHeight: frontHeight, alignment: .leading)
      .accessibilityElement(children: .combine)
    }
  }

  private func refreshButton(tint: Color) -> some View {
    Button(intent: RefreshOrbitIntent()) {
      RefreshMark().fill(tint).frame(width: 18, height: 18)
        .frame(width: 44, height: 44)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(text("refresh"))
  }

  private func list(_ payload: WidgetPayload) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      ForEach(Array(rows.prefix(fit.visible))) { row in rowView(row, payload: payload) }
    }
  }

  // The same skeleton rows as the Android widget: a status mark and a bar per row, in the well colour, named for VoiceOver.
  private var loadingSkeleton: some View {
    let widths: [CGFloat] = [150, 126, 102, 78, 54]
    let rowCount = max(1, min(Int(max(0, size.height - footerHeight) / rowHeight), widths.count))
    return VStack(alignment: .leading, spacing: 0) {
      ForEach(0..<rowCount, id: \.self) { index in
        HStack(spacing: 10) {
          Circle().fill(color("surface")).frame(width: 20, height: 20)
          // A bar takes its own width or the room left in the row, so the small family keeps the 12 point insets.
          RoundedRectangle(cornerRadius: 6).fill(color("surface")).frame(maxWidth: widths[index], minHeight: 12, maxHeight: 12)
        }
        .padding(.horizontal, 12)
        .frame(maxWidth: .infinity, minHeight: rowHeight, maxHeight: rowHeight, alignment: .leading)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(text("loading"))
  }

  // The footer of the drawing: the count, the habits that the list leaves out, the streak and the refresh.
  private var footer: some View {
    HStack(alignment: .center, spacing: 14) {
      if let payload = entry.payload, !(isDone && compact) {
        Text(String(format: text("count"), locale: locale, payload.completedCount, payload.totalCount))
          .font(OrbitFont.label(12)).monospacedDigit().lineLimit(1).fixedSize(horizontal: true, vertical: false)
          .foregroundStyle(mutedInk)
          .accessibilityLabel(String(format: text("progress"), locale: locale, payload.completedCount, payload.totalCount))
        if !compact && fit.hidden > 0 {
          Text(String(format: text("more"), locale: locale, fit.hidden))
            .font(OrbitFont.label(12)).lineLimit(1).foregroundStyle(mutedInk)
        }
      }
      Spacer(minLength: 0)
      if !compact { streak }
      refreshButton(tint: isDone ? .white : color("textMuted"))
    }
    .padding(.leading, 12)
    .padding(.trailing, 4)
    .frame(height: footerHeight)
  }

  // The streak hides at zero, and the unit drops first when the footer is narrow.
  @ViewBuilder private var streak: some View {
    if let payload = entry.payload, payload.currentStreak > 0 {
      ViewThatFits(in: .horizontal) {
        HStack(alignment: .firstTextBaseline, spacing: 4) { streakFigure(payload.currentStreak); streakUnit(payload.currentStreak) }
          .fixedSize(horizontal: true, vertical: false)
        streakFigure(payload.currentStreak).fixedSize(horizontal: true, vertical: false)
      }
    }
  }

  private func streakFigure(_ days: Int) -> some View {
    Text("\(days)").font(OrbitFont.display(15)).monospacedDigit().foregroundStyle(color("streakText")).lineLimit(1)
  }

  private func streakUnit(_ days: Int) -> some View {
    Text(text(days == 1 ? "day" : "days")).font(OrbitFont.label(12)).foregroundStyle(mutedInk).lineLimit(1)
  }

  @ViewBuilder private func statusMark(_ row: WidgetRow) -> some View {
    Group {
      if row.done {
        DoneMark().fill(color("textPrimary"), style: FillStyle(eoFill: true))
      } else if row.overdue {
        OverdueMark(color: color("overdue"))
      } else {
        Circle().stroke(color("statusEmpty"), lineWidth: 1.5).frame(width: 17, height: 17)
      }
    }
    .frame(width: 20, height: 20)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(text(row.statusKey))
  }

  private func badge(_ words: String) -> some View {
    Text(words).font(OrbitFont.label(12)).monospacedDigit().foregroundStyle(color("textSecondary")).lineLimit(1)
      .padding(.horizontal, 8)
      .frame(height: 18)
      .background(RoundedRectangle(cornerRadius: 8).fill(color("surface")))
      .fixedSize(horizontal: true, vertical: true)
  }

  private func rowView(_ row: WidgetRow, payload: WidgetPayload) -> some View {
    HStack(spacing: 10) {
      statusMark(row)
      VStack(alignment: .leading, spacing: 0) {
        HStack(spacing: 8) {
          Text(row.habit.title).font(OrbitFont.body(15)).lineLimit(1)
            .foregroundStyle(color(row.done ? "textMuted" : "textPrimary"))
          if row.habit.checklistTotal > 0 {
            badge(String(format: text("checklist"), "\(row.habit.checklistChecked)/\(row.habit.checklistTotal)"))
          }
        }
      }
      Spacer(minLength: 0)
      if row.childrenTotal > 0 {
        Text("\(row.childrenDone)/\(row.childrenTotal)")
          .font(OrbitFont.label(13)).monospacedDigit().foregroundStyle(color("textMuted")).lineLimit(1)
          .fixedSize(horizontal: true, vertical: false)
      } else if !compact, let time = row.habit.dueTime {
        Text(widgetTime(time, uses24HourClock: payload.uses24HourClock, language: language))
          .font(OrbitFont.label(13)).monospacedDigit().lineLimit(1)
          .foregroundStyle(color(row.overdue ? "overdue" : "textMuted"))
          .fixedSize(horizontal: true, vertical: false)
      }
      if row.deeperCount > 0 {
        Text(String(format: text("inside"), row.deeperCount))
          .font(OrbitFont.label(12)).monospacedDigit().foregroundStyle(color("textMuted")).lineLimit(1)
          .fixedSize(horizontal: true, vertical: false)
      }
    }
    .padding(.leading, row.depth == 0 ? 12 : 32)
    .padding(.trailing, 12)
    .frame(height: rowHeight)
    .accessibilityElement(children: .combine)
  }
}

struct OrbitWidgetView: View {
  let entry: OrbitEntry
  @Environment(\.colorScheme) private var colorScheme

  private var backgroundHex: String {
    let mode = colorScheme == .dark ? "dark" : "light"
    if !entry.signedOut, case .done = entry.payload?.front { return "#C4530F" }
    return entry.colors["\(mode)_background"] ?? WidgetColorFallbacks.values["\(mode)_background"] ?? "#000000"
  }

  private var background: Color {
    let rgb = UInt64(backgroundHex.dropFirst(), radix: 16) ?? 0
    return Color(red: Double((rgb >> 16) & 255) / 255, green: Double((rgb >> 8) & 255) / 255, blue: Double(rgb & 255) / 255)
  }

  var body: some View {
    GeometryReader { proxy in OrbitWidgetCard(entry: entry, size: proxy.size) }
      .widgetURL(URL(string: Bundle.main.object(forInfoDictionaryKey: "OrbitWidgetURL") as? String ?? "orbit:///"))
      .containerBackground(for: .widget) { background }
      .environment(\.locale, Locale(identifier: entry.language))
      // A limit that keeps the 44 point footer and the 50 point rows whole on the smallest family.
      .dynamicTypeSize(...DynamicTypeSize.xLarge)
  }
}

@main
struct OrbitHomeWidget: Widget {
  let kind = "OrbitWidget"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: OrbitProvider()) { OrbitWidgetView(entry: $0) }
      .configurationDisplayName("Orbit")
      .description(LocalizedStringKey("description"))
      .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
      // The card draws its own 12 point inset, so the system margin would shrink the 50 point rows.
      .contentMarginsDisabled()
  }
}
