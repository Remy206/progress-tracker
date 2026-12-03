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

  func applicationDidFinishLaunching(_ n: Notification) {
    startServer()
    loadPlacement()

    let conf = WKWebViewConfiguration()
    conf.userContentController.add(self, name: "size")
    conf.userContentController.add(self, name: "wake")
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
    panel.minSize = NSSize(width: 300, height: 70)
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
    panel.frameRect(forContentRect: NSRect(x: 0, y: 0, width: 100, height: max(content, 60))).height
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

  func tick() {
    updateShown()
    // A smaller height waits 1.5 s: lines that come and go while Claude works don't make it jump.
    if let s = shrinkTo, Date().timeIntervalSince(shrinkSince) > 1.5 { shrinkTo = nil; contentH = s; place(animate: true); return }
    guard attached, !userMoving, let a = anchorFrame() else { return }
    if let l = lastAnchor, l.equalTo(a) { return }
    place(animate: false)   // the Claude window moved: follow it exactly
  }

  func dragging(_ down: Bool) {
    if down { userMoving = true; return }
    userMoving = false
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
    if m.name == "wake" { if NSApp.isHidden { NSApp.unhide(nil) }; manualHidden = false; updateShown(); return }
    guard let raw = (m.body as? NSNumber)?.doubleValue else { return }
    let h = CGFloat(raw)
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
  @objc func quit() { NSApp.terminate(nil) }
  func applicationWillTerminate(_ n: Notification) { server?.terminate() }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
