// Progress Float: the progress card in a small always-on-top window, so it stays visible
// while the Chat (or Premiere, or anything) scrolls. Shows the same card as the Chat tab
// (and live Claude Code sessions), served by progress-chat/server.mjs --http.
//
// Placement: like the band above the prompt in Claude Code. By default the window sits just
// above the Chat input of the Claude window and follows that window when it moves or resizes.
// Drag it by the top strip: dropped on the Claude window it stays at that spot relative to the
// window (near the input spot, sidebar open or collapsed, it snaps exactly onto it)
// It shows only while the Claude Chat is in front: it fades out in the Code tab (Claude Code has
// its own card), in other apps and on other Spaces, and fades back in when you return.; dropped elsewhere it stays put.
import Cocoa
import WebKit

let PORT = 4478
let ENV = ProcessInfo.processInfo.environment
// server.mjs sits two folders up from the app (chat/float/Progress Float.app -> chat/server.mjs).
let SERVER = ENV["PROGRESS_CHAT_SERVER"]
  ?? Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("server.mjs").path
let NODE = ["/usr/local/bin/node", "/opt/homebrew/bin/node"].first { FileManager.default.isExecutableFile(atPath: $0) } ?? "/usr/local/bin/node"
// The app whose window the card docks to.
let ANCHOR_APP = ENV["PROGRESS_FLOAT_ANCHOR_APP"] ?? "Claude"
let ANCHOR_BUNDLE = ENV["PROGRESS_FLOAT_ANCHOR_BUNDLE"] ?? "com.anthropic.claudefordesktop"
// Written by the Chat card (server.mjs): "hidden" when the Chat is out of sight (Code tab).
let VIS_FILE = ENV["PROGRESS_CHAT_VIS"] ?? (FileManager.default.homeDirectoryForCurrentUser.path + "/.claude/progress-chat-vis.json")

// Spots measured on Claude Desktop's Chat: the input box (766 pt wide) is centred in the area
// right of the sidebar (open: 278 pt, centre +139; collapsed: 48 pt rail, centre +24), and its
// top is 82 pt above the window bottom. The card sits 8 pt above it, as wide as the input.
let SPOTS: [CGFloat] = [139, 24]        // dx for sidebar open / collapsed
let DEF_DX: CGFloat = SPOTS[0], DEF_DY: CGFloat = 90, DEF_W: CGFloat = 766
let SNAP: CGFloat = 48          // dropped this close to the default spot: snap into it
let DRAG_H: CGFloat = 30

// Drag strip along the top edge (under the window buttons): the web page swallows clicks,
// so this native strip moves the window, from the first click even when the panel is inactive.
final class DragStrip: NSView {
  var onDrag: ((Bool) -> Void)?
  override func acceptsFirstMouse(for e: NSEvent?) -> Bool { true }
  override func mouseDown(with e: NSEvent) {
    onDrag?(true)
    window?.performDrag(with: e)   // returns when the mouse is released
    onDrag?(false)
  }
  override func resetCursorRects() { addCursorRect(bounds, cursor: .openHand) }
}

// Buttons on the card answer the first click too (the panel never becomes active).
final class FirstClickWebView: WKWebView {
  override func acceptsFirstMouse(for e: NSEvent?) -> Bool { true }
}

final class App: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate {
  var panel: NSPanel!
  var web: WKWebView!
  var server: Process?
  var status: NSStatusItem!
  let prefs = UserDefaults.standard

  // Placement state (saved): attached to the Claude window at (dx, dy), or free (stays put).
  var attached = true
  var dx = DEF_DX, dy = DEF_DY, width = DEF_W
  var userMoving = false          // drag or live resize in progress: hands off
  var contentH: CGFloat = 160     // height the card asked for (after smoothing)
  var shrinkTo: CGFloat?          // a smaller height waiting to be confirmed
  var shrinkSince = Date()
  var lastAnchor: NSRect?
  // Visibility: only over the Claude Chat. Fades out in the Code tab, in other apps, off-Space.
  var shown = true
  var manualHidden = false        // ✕ or the menu: back at the next card update
  var chatVis = ""
  var visStamp: Date?
  // Accessibility (optional, exact): which Claude tab has the prompt, and where the Chat input is.
  var axApp: AXUIElement?
  var axPid: pid_t = 0
  var tab = ""                    // "chat" | "code" | "" (unknown)
  var inputRect: NSRect?          // Chat input box, Cocoa coordinates
  var lastInput: NSRect?
  var codeRadio: AXUIElement?     // the "Code" button of Claude's Chat/Code switch
  var lastSearch = Date.distantPast
  var chatInput: AXUIElement?     // the Chat prompt box, cached
  var webArea: AXUIElement?       // the page: its URL says new chat / conversation / Code
  var lastAreaSearch = Date.distantPast
  var pagePath = ""               // "/new", "/chat/<id>", "/epitaxy/…"
  // The conversation the current task runs in: full card there, one line in other chats.
  var cardId = ""
  var taskChat = ""
  var cardStartedAt: Double = 0
  var stateStamp: Date?
  var compactNow = false
  var resting = false             // the task is done (or idle): one line, beside the input
  var snapNextSize = false
  var lastInputSearch = Date.distantPast
  var lastDump = Date.distantPast
  var dumps = 0

  func applicationDidFinishLaunching(_ n: Notification) {
    startServer()
    loadPlacement()

    let conf = WKWebViewConfiguration()
    conf.userContentController.add(self, name: "size")
    conf.userContentController.add(self, name: "wake")
    conf.userContentController.add(self, name: "mode")
    if #available(macOS 14.0, *) { conf.preferences.inactiveSchedulingPolicy = .none }
    web = FirstClickWebView(frame: .zero, configuration: conf)
    web.navigationDelegate = self
    web.setValue(false, forKey: "drawsBackground")

    let start = initialFrame()
    panel = NSPanel(contentRect: start,
                    styleMask: [.titled, .closable, .resizable, .nonactivatingPanel, .fullSizeContentView, .utilityWindow],
                    backing: .buffered, defer: false)
    panel.title = "Progress"
    panel.titleVisibility = .hidden
    panel.titlebarAppearsTransparent = true
    panel.isMovableByWindowBackground = false   // only the top strip moves it: no accidental moves
    panel.level = .floating
    panel.hidesOnDeactivate = false
    panel.isFloatingPanel = true
    panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
    panel.minSize = NSSize(width: 300, height: 44)
    panel.delegate = self
    panel.alphaValue = 0
    shown = false
    let root = NSView(frame: NSRect(origin: .zero, size: start.size))
    web.frame = root.bounds
    web.autoresizingMask = [.width, .height]
    root.addSubview(web)
    let strip = DragStrip(frame: NSRect(x: 0, y: start.height - DRAG_H, width: start.width, height: DRAG_H))
    strip.autoresizingMask = [.width, .minYMargin]
    strip.onDrag = { [weak self] down in self?.dragging(down) }
    root.addSubview(strip, positioned: .above, relativeTo: web)
    panel.contentView = root
    contentH = start.height
    place(animate: false)

    status = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    status.button?.title = "◉"
    status.button?.toolTip = "Progress Float"
    let menu = NSMenu()
    menu.addItem(withTitle: "Afficher / masquer", action: #selector(toggle), keyEquivalent: "p")
    menu.addItem(withTitle: "Replacer au-dessus du chat", action: #selector(redock), keyEquivalent: "d")
    menu.addItem(withTitle: "Calage exact (Accessibilité)…", action: #selector(askAX), keyEquivalent: "")
    menu.addItem(withTitle: "Recharger", action: #selector(reload), keyEquivalent: "r")
    menu.addItem(.separator())
    menu.addItem(withTitle: "Quitter Progress Float", action: #selector(quit), keyEquivalent: "q")
    for i in menu.items { i.target = self }
    status.menu = menu

    // Follow the Claude window (moves, resizes, other screen). Runs during drags too.
    let t = Timer(timeInterval: 0.12, repeats: true) { [weak self] _ in self?.tick() }
    RunLoop.main.add(t, forMode: .common)
    NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { [weak self] _ in self?.updateShown() }
    NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.activeSpaceDidChangeNotification, object: nil, queue: .main) { [weak self] _ in self?.updateShown() }
    // Exact mode needs Accessibility: ask once (the user decides in System Settings).
    logEvent("launch \(Bundle.main.infoDictionary?["CFBundleShortVersionString"] ?? "?"), accessibility \(AXIsProcessTrusted() ? "allowed" : "not allowed")")
    if !AXIsProcessTrusted() && !prefs.bool(forKey: "axAsked") { prefs.set(true, forKey: "axAsked"); askAX() }
    updateShown()

    load()
  }

  // MARK: placement

  func loadPlacement() {
    if prefs.object(forKey: "attached") != nil {
      attached = prefs.bool(forKey: "attached")
      dx = CGFloat(prefs.double(forKey: "dx")); dy = CGFloat(prefs.double(forKey: "dy"))
      width = max(300, CGFloat(prefs.double(forKey: "width")))
    }
  }
  func savePlacement() {
    prefs.set(attached, forKey: "attached")
    prefs.set(Double(dx), forKey: "dx"); prefs.set(Double(dy), forKey: "dy"); prefs.set(Double(width), forKey: "width")
  }

  // Front-most on-screen window of the anchor app, in Cocoa screen coordinates.
  // (Window bounds and owner names need no Screen Recording permission.)
  func anchorFrame() -> NSRect? {
    guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]],
          let primaryH = NSScreen.screens.first?.frame.height else { return nil }
    for w in list {
      guard (w[kCGWindowOwnerName as String] as? String) == ANCHOR_APP,
            (w[kCGWindowLayer as String] as? Int) == 0,
            let b = w[kCGWindowBounds as String] as? NSDictionary,
            let r = CGRect(dictionaryRepresentation: b), r.width >= 480, r.height >= 360 else { continue }
      return NSRect(x: r.minX, y: primaryH - r.maxY, width: r.width, height: r.height)
    }
    return nil
  }

  func initialFrame() -> NSRect {
    if attached, let a = anchorFrame() { return dockedFrame(a, h: 160) }
    if let s = prefs.string(forKey: "freeFrame") { let r = NSRectFromString(s); if r.width > 0 { return r } }
    let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    return NSRect(x: screen.maxX - 456, y: screen.maxY - 176, width: 440, height: 160)
  }

  // Attached: bottom edge fixed at the spot (the card grows upward, like the band above the prompt).
  func dockedFrame(_ a: NSRect, h: CGFloat) -> NSRect {
    // Exact: on the Chat input itself (follows the sidebar and a multi-line input), unless the
    // user put the card somewhere else on the window.
    // One line: in the empty margin right of the input when there is room (covers no text).
    if compactNow, tab == "chat", let r = inputRect, a.intersects(r), dy == DEF_DY, SPOTS.contains(dx) {
      let gx = r.maxX + 12, gw = min(400, a.maxX - gx - 12)
      if gw >= 260 { return NSRect(x: round(gx), y: round(r.maxY - min(h, 64)), width: round(gw), height: min(h, 64)) }
    }
    if tab == "chat", let r = inputRect, a.intersects(r), dy == DEF_DY, SPOTS.contains(dx) {
      let hh = min(h, max(120, a.maxY - r.maxY - 48))
      return NSRect(x: round(r.minX), y: round(r.maxY + 8), width: round(r.width), height: hh)
    }
    let w = min(width, a.width - 16)
    let maxH = max(120, a.height - dy - 40)
    let hh = min(h, maxH)
    var f = NSRect(x: round(a.midX + dx - w / 2), y: round(a.minY + dy), width: w, height: hh)
    f.origin.x = min(max(f.minX, a.minX + 8), a.maxX - w - 8)
    return f
  }

  func place(animate: Bool) {
    guard !userMoving else { return }
    var target: NSRect
    if attached, let a = anchorFrame() {
      lastAnchor = a
      target = dockedFrame(a, h: frameH(contentH))
    } else {
      // Free (or Claude not on screen): stay where it is, top edge fixed.
      let f = panel.frame
      let h = frameH(contentH)
      target = NSRect(x: f.minX, y: f.maxY - h, width: f.width, height: h)
      if let vis = (panel.screen ?? NSScreen.main)?.visibleFrame {
        target.size.height = min(target.height, vis.height * 0.8)
        if target.minY < vis.minY { target.origin.y = vis.minY }
      }
    }
    let f = panel.frame
    if abs(f.minX - target.minX) < 0.5 && abs(f.minY - target.minY) < 0.5
        && abs(f.width - target.width) < 0.5 && abs(f.height - target.height) < 0.5 { return }
    if animate {
      NSAnimationContext.runAnimationGroup { c in c.duration = 0.16; panel.animator().setFrame(target, display: true) }
    } else {
      panel.setFrame(target, display: true)
    }
  }

  func frameH(_ content: CGFloat) -> CGFloat {
    panel.frameRect(forContentRect: NSRect(x: 0, y: 0, width: 100, height: max(content, 44))).height
  }

  // MARK: visibility

  func readVis() {
    guard let a = try? FileManager.default.attributesOfItem(atPath: VIS_FILE), let m = a[.modificationDate] as? Date else { chatVis = ""; return }
    if m == visStamp { return }
    visStamp = m
    if let d = FileManager.default.contents(atPath: VIS_FILE),
       let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] { chatVis = j["vis"] as? String ?? "" }
  }

  func wantShown() -> Bool {
    if manualHidden { return false }
    if tab == "code" { return false }   // Claude Code shows its own card
    // Chat: only inside a conversation (not on the new-chat page, projects, settings…).
    if tab == "chat" && !pagePath.isEmpty && chatId == nil { return false }
    guard let front = NSWorkspace.shared.frontmostApplication,
          front.bundleIdentifier == ANCHOR_BUNDLE || front.localizedName == ANCHOR_APP else { return false }
    if attached && anchorFrame() == nil { return false }
    return chatVis != "hidden"
  }

  func updateShown() {
    readVis()
    let want = wantShown()
    if want == shown { return }
    shown = want
    if want {
      place(animate: false)
      panel.orderFrontRegardless()
      NSAnimationContext.runAnimationGroup { c in c.duration = 0.18; panel.animator().alphaValue = 1 }
    } else {
      NSAnimationContext.runAnimationGroup({ c in c.duration = 0.14; panel.animator().alphaValue = 0 },
                                           completionHandler: { if !self.shown { self.panel.orderOut(nil) } })
    }
  }

  // ✕ fades the window out instead of closing it; the next card update brings it back.
  func windowShouldClose(_ w: NSWindow) -> Bool { manualHidden = true; updateShown(); return false }

  // MARK: accessibility

  func axAttr(_ e: AXUIElement, _ a: String) -> AnyObject? {
    var v: AnyObject?
    return AXUIElementCopyAttributeValue(e, a as CFString, &v) == .success ? v : nil
  }
  func axFrame(_ e: AXUIElement) -> CGRect? {
    guard let p = axAttr(e, kAXPositionAttribute), let z = axAttr(e, kAXSizeAttribute) else { return nil }
    var pt = CGPoint.zero, sz = CGSize.zero
    AXValueGetValue(p as! AXValue, .cgPoint, &pt); AXValueGetValue(z as! AXValue, .cgSize, &sz)
    return CGRect(origin: pt, size: sz)
  }
  func cocoa(_ r: CGRect) -> NSRect {
    let primaryH = NSScreen.screens.first?.frame.height ?? 0
    return NSRect(x: r.minX, y: primaryH - r.maxY, width: r.width, height: r.height)
  }
  func axText(_ e: AXUIElement) -> String {
    ["AXPlaceholderValue", kAXDescriptionAttribute, kAXTitleAttribute, kAXHelpAttribute, "AXDOMIdentifier"]
      .compactMap { axAttr(e, $0) as? String }.joined(separator: " ")
      + " " + ((axAttr(e, "AXDOMClassList") as? [String]) ?? []).joined(separator: " ")
  }

  // Claude's tab switch: AXRadioGroup "Mode" > AXRadioButton "Claude" / "Code" (value 1 = on).
  // It sits near the top of the tree, so a depth-first search stops early.
  func findCodeRadio(_ a: AXUIElement) -> AXUIElement? {
    var seen = 0
    func walk(_ e: AXUIElement, _ d: Int) -> AXUIElement? {
      seen += 1; if seen > 1500 || d > 30 { return nil }
      if (axAttr(e, kAXRoleAttribute) as? String) == "AXRadioButton",
         (axAttr(e, kAXTitleAttribute) as? String ?? axAttr(e, kAXDescriptionAttribute) as? String) == "Code" { return e }
      for c in (axAttr(e, kAXChildrenAttribute) as? [AXUIElement]) ?? [] { if let r = walk(c, d + 1) { return r } }
      return nil
    }
    for w in (axAttr(a, kAXWindowsAttribute) as? [AXUIElement]) ?? [] { if let r = walk(w, 0) { return r } }
    return nil
  }

  // The Chat prompt box: an AXTextArea named "Prompt" in the bottom part of the window.
  // The message list comes before it in the tree, so it is skipped.
  func findChatInput(_ a: AXUIElement, _ win: NSRect) -> AXUIElement? {
    var seen = 0
    func walk(_ e: AXUIElement, _ d: Int) -> AXUIElement? {
      seen += 1; if seen > 4000 || d > 45 { return nil }
      let role = axAttr(e, kAXRoleAttribute) as? String ?? ""
      if role == "AXGroup", (axAttr(e, kAXDescriptionAttribute) as? String) == "Chat messages" { return nil }
      if role == "AXTextArea", let r = axFrame(e), r.width >= 280, cocoa(r).minY < win.minY + win.height * 0.45,
         axText(e).lowercased().contains("prompt") { return e }
      for c in (axAttr(e, kAXChildrenAttribute) as? [AXUIElement]) ?? [] { if let r = walk(c, d + 1) { return r } }
      return nil
    }
    for w in (axAttr(a, kAXWindowsAttribute) as? [AXUIElement]) ?? [] { if let r = walk(w, 0) { return r } }
    return nil
  }

  func findWebArea(_ a: AXUIElement) -> AXUIElement? {
    var seen = 0
    func walk(_ e: AXUIElement, _ d: Int) -> AXUIElement? {
      seen += 1; if seen > 400 || d > 25 { return nil }
      if (axAttr(e, kAXRoleAttribute) as? String) == "AXWebArea" { return e }
      for c in (axAttr(e, kAXChildrenAttribute) as? [AXUIElement]) ?? [] { if let r = walk(c, d + 1) { return r } }
      return nil
    }
    for w in (axAttr(a, kAXWindowsAttribute) as? [AXUIElement]) ?? [] { if let r = walk(w, 0) { return r } }
    return nil
  }

  func readPage(_ a: AXUIElement) {
    if webArea == nil, Date().timeIntervalSince(lastAreaSearch) > 1.5 { lastAreaSearch = Date(); webArea = findWebArea(a) }
    guard let w = webArea else { return }
    let v = axAttr(w, kAXURLAttribute)
    guard let u = (v as? URL) ?? (v as? String).flatMap(URL.init(string:)) else { webArea = nil; return }
    if u.path != pagePath { pagePath = u.path; chatInput = nil; inputRect = nil; logEvent("page \(pagePath)") }
  }
  var chatId: String? {
    let c = pagePath.split(separator: "/")
    return c.count >= 2 && c[0] == "chat" ? String(c[1]) : nil
  }

  // A new task (new card id in the state file): it belongs to the conversation on screen.
  func readCard() {
    let path = FileManager.default.homeDirectoryForCurrentUser.path + "/.claude/progress-chat-state.json"
    if let a = try? FileManager.default.attributesOfItem(atPath: path), let m = a[.modificationDate] as? Date, m != stateStamp {
      stateStamp = m
      if let d = FileManager.default.contents(atPath: path),
         let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
         let card = j["card"] as? [String: Any], let id = card["id"] as? String, id != cardId {
        cardId = id
        cardStartedAt = (card["startedAt"] as? Double ?? 0) / 1000
        if prefs.string(forKey: "taskCard") == id { taskChat = prefs.string(forKey: "taskChat") ?? "" }
        else { taskChat = ""; prefs.set(id, forKey: "taskCard"); prefs.set("", forKey: "taskChat") }
      }
    }
    // Not claimed yet: the first conversation seen within 2 min of the task start is its home.
    if taskChat.isEmpty, !cardId.isEmpty, let c = chatId, Date().timeIntervalSince1970 - cardStartedAt < 120 {
      taskChat = c; prefs.set(c, forKey: "taskChat"); logEvent("task \(cardId) lives in chat \(c)")
    }
  }

  func applyCompact() {
    let otherChat = tab == "chat" && chatId != nil && !taskChat.isEmpty && chatId != taskChat
    let want = otherChat || resting
    if want == compactNow { return }
    compactNow = want
    snapNextSize = true
    web.evaluateJavaScript("window.pfCompact && window.pfCompact(\(want))", completionHandler: nil)
    lastAnchor = nil   // re-place at once
  }
  func webView(_ w: WKWebView, didFinish n: WKNavigation!) {
    if compactNow { web.evaluateJavaScript("window.pfCompact && window.pfCompact(true)", completionHandler: nil) }
  }

  func readTab(_ a: AXUIElement) -> String? {
    if codeRadio == nil, Date().timeIntervalSince(lastSearch) > 1.5 {
      lastSearch = Date(); codeRadio = findCodeRadio(a)
      if codeRadio != nil { logEvent("found the Chat/Code switch") }
    }
    guard let r = codeRadio else { return nil }
    guard let v = axAttr(r, kAXValueAttribute) else { codeRadio = nil; return nil }   // gone: search again
    return ((v as? NSNumber)?.intValue ?? 0) == 1 ? "code" : "chat"
  }

  // The tab comes from Claude's Chat/Code switch; the Chat input frame (where the card goes)
  // from the focused prompt box.
  func axRefresh() {
    guard AXIsProcessTrusted(), let app = NSRunningApplication.runningApplications(withBundleIdentifier: ANCHOR_BUNDLE).first else { return }
    if app.processIdentifier != axPid {
      axPid = app.processIdentifier
      let a = AXUIElementCreateApplication(axPid)
      AXUIElementSetMessagingTimeout(a, 0.2)
      AXUIElementSetAttributeValue(a, "AXManualAccessibility" as CFString, kCFBooleanTrue)   // Electron: expose the page
      axApp = a
      logEvent("accessibility on for pid \(axPid)")
    }
    guard let a = axApp else { return }
    maybeDump(a)
    if let t = readTab(a), t != tab { tab = t; logEvent("tab \(tab)"); inputRect = nil; chatInput = nil }
    readPage(a)
    readCard()
    applyCompact()
    guard tab == "chat", let win = anchorFrame() else { return }
    if chatInput == nil, Date().timeIntervalSince(lastInputSearch) > 1.5 {
      lastInputSearch = Date(); chatInput = findChatInput(a, win)
    }
    guard let el = chatInput, let r = axFrame(el), r.width >= 280 else { chatInput = nil; return }
    // The text line sits inside the input box (padding, + and send buttons): use the box.
    var box = r
    var up = axAttr(el, kAXParentAttribute)
    for _ in 0..<8 {
      guard let p = up else { break }
      let pe = p as! AXUIElement
      // Keep the outermost one that still hugs the text (the visible box with its border).
      if let f = axFrame(pe), f.width >= box.width, f.width <= r.width + 80, f.height <= r.height + 120, f.contains(CGPoint(x: r.midX, y: r.midY)) { box = f }
      up = axAttr(pe, kAXParentAttribute)
    }
    let c = cocoa(box)
    if inputRect == nil || !inputRect!.equalTo(c) { inputRect = c; logEvent("chat input \(Int(c.minX)),\(Int(c.minY)) \(Int(c.width))x\(Int(c.height))") }
  }

  @objc func askAX() {
    let opts = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
    _ = AXIsProcessTrustedWithOptions(opts)
  }

  // Debug: while ~/.claude/progress-float-axdump exists, dump Claude's accessibility tree every 3 s.
  func maybeDump(_ a: AXUIElement) {
    let trigger = FileManager.default.homeDirectoryForCurrentUser.path + "/.claude/progress-float-axdump"
    guard FileManager.default.fileExists(atPath: trigger), Date().timeIntervalSince(lastDump) > 3 else { return }
    lastDump = Date(); dumps += 1
    if dumps > 30 { try? FileManager.default.removeItem(atPath: trigger); dumps = 0; return }
    let stamp = ISO8601DateFormatter().string(from: Date())
    DispatchQueue.global(qos: .utility).async {
      var out = "dump \(stamp)\n", n = 0
      if let f = self.axAttr(a, kAXFocusedUIElementAttribute) {
        let e = f as! AXUIElement
        out += "FOCUSED \(self.axAttr(e, kAXRoleAttribute) ?? "" as AnyObject) \(self.axText(e)) \(self.axFrame(e) ?? .zero)\n"
      }
      func walk(_ e: AXUIElement, _ d: Int) {
        n += 1; if n > 5000 || d > 45 { return }
        let role = self.axAttr(e, kAXRoleAttribute) as? String ?? "?"
        var val = (self.axAttr(e, kAXValueAttribute) as? String ?? "").replacingOccurrences(of: "\n", with: " ")
        if val.count > 50 { val = String(val.prefix(50)) + "…" }
        let sel = (self.axAttr(e, kAXSelectedAttribute) as? Bool) == true ? " SELECTED" : ""
        let fr = self.axFrame(e).map { "\(Int($0.minX)),\(Int($0.minY)) \(Int($0.width))x\(Int($0.height))" } ?? ""
        var url = ""
        if role == "AXWebArea" { url = " URL=" + ((self.axAttr(e, kAXURLAttribute) as? URL)?.absoluteString ?? (self.axAttr(e, kAXURLAttribute) as? String ?? "?")) }
        out += String(repeating: " ", count: d) + "\(role) [\(self.axText(e).prefix(120))] '\(val)'\(sel) \(fr)\(url)\n"
        for c in (self.axAttr(e, kAXChildrenAttribute) as? [AXUIElement]) ?? [] { walk(c, d + 1) }
      }
      for w in (self.axAttr(a, kAXWindowsAttribute) as? [AXUIElement]) ?? [] { walk(w, 0) }
      let dir = FileManager.default.homeDirectoryForCurrentUser.path + "/Library/Logs/ProgressFloat"
      try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
      try? out.write(toFile: dir + "/ax-\(stamp.replacingOccurrences(of: ":", with: "")).txt", atomically: true, encoding: .utf8)
    }
  }

  func logEvent(_ s: String) {
    let dir = FileManager.default.homeDirectoryForCurrentUser.path + "/Library/Logs/ProgressFloat"
    try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
    let line = "\(ISO8601DateFormatter().string(from: Date())) \(s)\n"
    if let h = FileHandle(forWritingAtPath: dir + "/events.log") { h.seekToEndOfFile(); h.write(line.data(using: .utf8)!); h.closeFile() }
    else { try? line.write(toFile: dir + "/events.log", atomically: true, encoding: .utf8) }
  }

  func tick() {
    axRefresh()
    updateShown()
    // A smaller height waits 1.5 s: lines that come and go while Claude works don't make it jump.
    if let s = shrinkTo, Date().timeIntervalSince(shrinkSince) > 1.5 { shrinkTo = nil; contentH = s; place(animate: true); return }
    guard attached, !userMoving, let a = anchorFrame() else { return }
    if let l = lastAnchor, l.equalTo(a), lastInput == inputRect { return }
    lastInput = inputRect
    place(animate: false)   // the Claude window moved: follow it exactly
  }

  var dragStart = NSPoint.zero
  func dragging(_ down: Bool) {
    if down { userMoving = true; dragStart = panel.frame.origin; return }
    userMoving = false
    let o = panel.frame.origin
    // A click that did not move the window changes nothing.
    if abs(o.x - dragStart.x) < 3 && abs(o.y - dragStart.y) < 3 { place(animate: false); return }
    // The one-line spot is automatic: never save it as the card's place, go back to it.
    if compactNow { lastAnchor = nil; place(animate: true); return }
    dropped()
  }

  // Where the user let go decides the mode.
  func dropped() {
    let f = panel.frame
    width = f.width
    if let a = anchorFrame(), a.contains(NSPoint(x: f.midX, y: f.minY + 20)) {
      attached = true
      dx = f.midX - a.midX; dy = f.minY - a.minY
      // Near one of the input spots (sidebar open or collapsed): snap exactly onto it.
      if abs(dy - DEF_DY) < SNAP, let spot = SPOTS.first(where: { abs(dx - $0) < SNAP }) { dx = spot; dy = DEF_DY; width = DEF_W }
      lastAnchor = nil
      savePlacement()
      place(animate: true)
    } else {
      attached = false
      prefs.set(NSStringFromRect(f), forKey: "freeFrame")
      savePlacement()
    }
  }

  // Only a resize done with the mouse counts (animated resizes post the same notifications).
  var userResizing = false
  func windowWillStartLiveResize(_ n: Notification) {
    guard NSEvent.pressedMouseButtons != 0 else { return }
    userResizing = true; userMoving = true
  }
  func windowDidEndLiveResize(_ n: Notification) {
    guard userResizing else { return }
    userResizing = false; userMoving = false
    // A manual height would be undone by the card anyway: keep only the width and the spot.
    if attached && anchorFrame() == nil { width = panel.frame.width; savePlacement(); return }
    dropped()
  }

  @objc func redock() {
    attached = true; dx = DEF_DX; dy = DEF_DY; width = DEF_W
    lastAnchor = nil
    savePlacement()
    if NSApp.isHidden { NSApp.unhide(nil) }
    manualHidden = false
    place(animate: true)
    updateShown()
  }

  // MARK: server + page

  func startServer() {
    let p = Process()
    p.executableURL = URL(fileURLWithPath: NODE)
    p.arguments = ["--experimental-strip-types", "--no-warnings", SERVER, "--http", String(PORT)]
    p.standardOutput = FileHandle.nullDevice
    p.standardError = FileHandle.nullDevice
    // If the server stops (port taken, crash), start it again: the card would freeze otherwise.
    p.terminationHandler = { [weak self] _ in
      DispatchQueue.main.asyncAfter(deadline: .now() + 2) { guard let self, !self.quitting else { return }; self.logEvent("card server stopped: restarting"); self.startServer() }
    }
    do { try p.run(); server = p } catch { NSLog("progress-float: server failed: \(error)") }
  }

  func load() {
    web.load(URLRequest(url: URL(string: "http://127.0.0.1:\(PORT)/")!))
  }

  // The local server takes a moment to start: retry until the page loads.
  func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { self.load() }
  }
  func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) {
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { self.load() }
  }

  func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage) {
    // A new card update arrived: a window the user closed comes back.
    if m.name == "mode" {
      let r = (m.body as? String) == "rest"
      if r != resting { resting = r; logEvent(r ? "task done: one line" : "task running: full card"); applyCompact() }
      return
    }
    if m.name == "wake" { if NSApp.isHidden { NSApp.unhide(nil) }; manualHidden = false; updateShown(); return }
    guard let raw = (m.body as? NSNumber)?.doubleValue else { return }
    let h = CGFloat(raw)
    if snapNextSize { snapNextSize = false; shrinkTo = nil; contentH = h; place(animate: true); return }
    if h > contentH + 0.5 {
      // Growing: at once (nothing gets cut), smoothly.
      shrinkTo = nil; contentH = h; place(animate: true)
    } else if h < contentH - 0.5 {
      if shrinkTo == nil || abs(shrinkTo! - h) > 0.5 { shrinkSince = Date() }
      shrinkTo = h
    } else {
      shrinkTo = nil
    }
  }

  @objc func toggle() { manualHidden = shown; updateShown() }
  @objc func reload() { load() }
  var quitting = false
  @objc func quit() { quitting = true; NSApp.terminate(nil) }
  func applicationWillTerminate(_ n: Notification) { quitting = true; server?.terminate() }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
