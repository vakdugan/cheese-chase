import UIKit
import WebKit

final class GameViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private var web: WKWebView!
    private let light = UIImpactFeedbackGenerator(style: .light)
    private let heavy = UIImpactFeedbackGenerator(style: .heavy)
    private let result = UINotificationFeedbackGenerator()

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all } // a fast thumb never leaves the game
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        traitCollection.userInterfaceIdiom == .phone ? .landscape : .all
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.09, green: 0.04, blue: 0.19, alpha: 1)

        let setup = WKWebViewConfiguration()
        setup.setURLSchemeHandler(GameFiles(), forURLScheme: GameFiles.scheme)
        setup.allowsInlineMediaPlayback = true
        setup.mediaTypesRequiringUserActionForPlayback = []
        setup.userContentController.add(Messages(self), name: "app")

        web = WKWebView(frame: view.bounds, configuration: setup)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.isOpaque = false
        web.backgroundColor = .clear
        web.navigationDelegate = self
        web.uiDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.allowsLinkPreview = false
        #if DEBUG
        web.isInspectable = true
        #endif
        view.addSubview(web)
        web.load(URLRequest(url: GameFiles.start))
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        web.becomeFirstResponder() // keyboard on iPad and Mac
    }

    // MARK: Messages from the game

    fileprivate func received(_ body: [String: Any]) {
        switch body["do"] as? String {
        case "feel":
            switch body["how"] as? String {
            case "heavy": heavy.impactOccurred()
            case "win": result.notificationOccurred(.success)
            default: light.impactOccurred()
            }
        case "awake": // the screen stays on during a game, not in the menu
            UIApplication.shared.isIdleTimerDisabled = body["on"] as? Bool ?? false
        case "share":
            guard let text = body["text"] as? String, text.count < 1000 else { return }
            var items: [Any] = [text]
            if let code = body["png"] as? String, let data = Data(base64Encoded: code), let image = UIImage(data: data) {
                items.insert(image, at: 0)
            }
            askGrownUp { [weak self] in self?.share(items) }
        case "privacy":
            askGrownUp { UIApplication.shared.open(URL(string: "https://vakdugan.github.io/cheese-chase/privacy.html")!) }
        default:
            break
        }
    }

    private func share(_ items: [Any]) {
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        sheet.popoverPresentationController?.permittedArrowDirections = []
        present(sheet, animated: true)
    }

    /// Everything that leaves the game sits behind a question for grown-ups.
    private func askGrownUp(_ done: @escaping () -> Void) {
        guard presentedViewController == nil else { return }
        let a = Int.random(in: 6...9), b = Int.random(in: 12...19)
        let words = NumberFormatter.localizedString(from: NSNumber(value: b), number: .spellOut)
        let box = UIAlertController(title: "Ask a grown-up",
                                    message: "To go on, a grown-up needs to answer:\nWhat is \(a) times \(words)?", preferredStyle: .alert)
        box.addTextField { $0.keyboardType = .numberPad; $0.placeholder = "Answer" }
        box.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        box.addAction(UIAlertAction(title: "Continue", style: .default) { [weak box] _ in
            let answer = box?.textFields?.first?.text?.trimmingCharacters(in: .whitespaces) ?? ""
            if Int(answer) == a * b { DispatchQueue.main.async(execute: done) }
        })
        present(box, animated: true)
    }

    // MARK: Staying inside the game

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.scheme == GameFiles.scheme ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? { nil }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { // memory ran out: start the game again
        webView.load(URLRequest(url: GameFiles.start))
    }
}

/// Holds the screen weakly, so the web view and the screen do not keep each other alive.
private final class Messages: NSObject, WKScriptMessageHandler {
    weak var screen: GameViewController?
    init(_ screen: GameViewController) { self.screen = screen }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let body = message.body as? [String: Any] else { return }
        screen?.received(body)
    }
}
