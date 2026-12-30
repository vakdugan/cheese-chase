import UniformTypeIdentifiers
import WebKit

/// Serves the game from inside the app, so it starts at once and works without internet.
/// A fixed address (cheese://game) also keeps the saved scores in one safe place.
final class GameFiles: NSObject, WKURLSchemeHandler {
    static let scheme = "cheese"
    static let start = URL(string: "cheese://game/index.html")!

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let name = task.request.url?.lastPathComponent ?? ""
        guard let url = task.request.url,
              let file = Bundle.main.url(forResource: name, withExtension: nil),
              let data = try? Data(contentsOf: file) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let type = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        let headers = ["Content-Type": type.hasPrefix("text/") ? type + "; charset=utf-8" : type,
                       "Content-Length": String(data.count), "Cache-Control": "no-store"]
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
