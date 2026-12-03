// Progress Float: the progress card in a small always-on-top window, so it stays visible
// while the Chat (or Premiere, or anything) scrolls. Shows the same card as the Chat tab
// (and live Claude Code sessions), served by progress-chat/server.mjs --http.
import Cocoa
import WebKit

let PORT = 4478
let HOME = FileManager.default.homeDirectoryForCurrentUser.path
// server.mjs sits two folders up from the app (chat/float/Progress Float.app -> chat/server.mjs).
let SERVER = ProcessInfo.processInfo.environment["PROGRESS_CHAT_SERVER"]
  ?? Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("server.mjs").path
let NODE = ["/usr/local/bin/node", "/opt/homebrew/bin/node"].first { FileManager.default.isExecutableFile(atPath: $0) } ?? "/usr/local/bin/node"

// Drag strip along the top edge (under the window buttons): the web page swallows clicks,
// so this native strip moves the window, from the first click even when the panel is inactive.
final class DragStrip: NSView {
  override func acceptsFirstMouse(for e: NSEvent?) -> Bool { true }
  override var mouseDownCanMoveWindow: Bool { true }
  override func mouseDown(with e: NSEvent) { window?.performDrag(with: e) }
  override func resetCursorRects() { addCursorRect(bounds, cursor: .openHand) }
}

// Buttons on the card answer the first click too (the panel never becomes active).
final class FirstClickWebView: WKWebView {
  override func acceptsFirstMouse(for e: NSEvent?) -> Bool { true }
}

let DRAG_H: CGFloat = 30

final class App: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
  var panel: NSPanel!
  var web: WKWebView!
  var server: Process?
  var status: NSStatusItem!
  var autoHeight = true

  func applicationDidFinishLaunching(_ n: Notification) {
    startServer()

    let conf = WKWebViewConfiguration()
    conf.userContentController.add(self, name: "size")
    conf.userContentController.add(self, name: "wake")
    if #available(macOS 14.0, *) { conf.preferences.inactiveSchedulingPolicy = .none }
    web = FirstClickWebView(frame: .zero, configuration: conf)
    web.navigationDelegate = self
    web.setValue(false, forKey: "drawsBackground")

    let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    let w: CGFloat = 440, h: CGFloat = 160
    panel = NSPanel(contentRect: NSRect(x: screen.maxX - w - 16, y: screen.maxY - h - 16, width: w, height: h),
                    styleMask: [.titled, .closable, .resizable, .nonactivatingPanel, .fullSizeContentView, .utilityWindow],
                    backing: .buffered, defer: false)
    panel.title = "Progress"
    panel.titleVisibility = .hidden
    panel.titlebarAppearsTransparent = true
    panel.isMovableByWindowBackground = true
    panel.level = .floating
    panel.hidesOnDeactivate = false
    panel.isFloatingPanel = true
    panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
    panel.minSize = NSSize(width: 300, height: 70)
    let root = NSView(frame: NSRect(x: 0, y: 0, width: w, height: h))
    web.frame = root.bounds
    web.autoresizingMask = [.width, .height]
    root.addSubview(web)
    let strip = DragStrip(frame: NSRect(x: 0, y: h - DRAG_H, width: w, height: DRAG_H))
    strip.autoresizingMask = [.width, .minYMargin]
    root.addSubview(strip, positioned: .above, relativeTo: web)
    panel.contentView = root
    panel.setFrameAutosaveName("ProgressFloatPanel")
    panel.orderFrontRegardless()

    status = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    status.button?.title = "◉"
    status.button?.toolTip = "Progress Float"
    let menu = NSMenu()
    menu.addItem(withTitle: "Afficher / masquer", action: #selector(toggle), keyEquivalent: "p")
    menu.addItem(withTitle: "Recharger", action: #selector(reload), keyEquivalent: "r")
    menu.addItem(.separator())
    menu.addItem(withTitle: "Quitter Progress Float", action: #selector(quit), keyEquivalent: "q")
    for i in menu.items { i.target = self }
    status.menu = menu

    load()
  }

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

  // The card reports its height: the window follows it, top edge fixed.
  func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage) {
    // A new card update arrived: a window the user closed comes back.
    if m.name == "wake" { if NSApp.isHidden { NSApp.unhide(nil) }; if !panel.isVisible { panel.orderFrontRegardless() }; return }
    guard autoHeight, let h = (m.body as? NSNumber)?.doubleValue else { return }
    applyHeight(CGFloat(h))
  }

  // Never resize while the mouse button is down (a drag in progress): retry once it is released.
  var pendingH: CGFloat?
  func applyHeight(_ h: CGFloat) {
    if NSEvent.pressedMouseButtons != 0 {
      let first = pendingH == nil
      pendingH = h
      if first { DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { self.retryHeight() } }
      return
    }
    pendingH = nil
    resize(to: h)
  }
  func retryHeight() {
    guard let h = pendingH else { return }
    pendingH = nil
    applyHeight(h)
  }
  func resize(to h: CGFloat) {
    let maxH = (panel.screen?.visibleFrame.height ?? 900) * 0.8
    let want = min(max(h, 60), maxH)
    let content = panel.contentRect(forFrameRect: panel.frame)
    let delta = want - content.height
    if abs(delta) < 1 { return }
    var f = panel.frame
    f.origin.y -= delta
    f.size.height += delta
    panel.setFrame(f, display: true, animate: false)
  }

  @objc func toggle() { panel.isVisible ? panel.orderOut(nil) : panel.orderFrontRegardless() }
  @objc func reload() { load() }
  @objc func quit() { NSApp.terminate(nil) }
  func applicationWillTerminate(_ n: Notification) { server?.terminate() }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
