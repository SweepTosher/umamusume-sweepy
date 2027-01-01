(() => {
    const channel = window.SweepyPort;
    if (!channel || !window.ReadableStream || !window.ResizeObserver ||
        !Element.prototype.replaceChildren || !String.prototype.replaceAll ||
        !CSS.supports("selector(:is(body))")) return;
    const pending = new Map();
    const encoder = new TextEncoder();
    let sequence = 0;

    function send(message) {
        channel.postMessage(JSON.stringify(message));
    }

    function request(path, options = {}) {
        const { method = "GET", body, signal } = options;
        const url = new URL(path, location.href);
        return new Promise((resolve, reject) => {
            const id = ++sequence;
            let stream;
            function finish() {
                pending.delete(id);
                if (signal) signal.removeEventListener("abort", abort);
            }
            function abort() {
                finish();
                const error = new DOMException("Request cancelled", "AbortError");
                if (stream) stream.error(error);
                else reject(error);
                send({ cancel: id });
            }
            if (signal?.aborted) return reject(new DOMException("Request cancelled", "AbortError"));
            if (signal) signal.addEventListener("abort", abort, { once: true });
            pending.set(id, reply => {
                if (reply.event !== undefined) {
                    if (!stream) {
                        const body = new ReadableStream({
                            start(controller) { stream = controller; },
                            cancel: abort,
                        });
                        resolve(new Response(body, { headers: { "Content-Type": "text/event-stream" } }));
                    }
                    stream.enqueue(encoder.encode("data: " + reply.event + "\n\n"));
                    return;
                }
                finish();
                if (stream) {
                    if (reply.status >= 400) stream.error(new Error(reply.body.detail));
                    else stream.close();
                    return;
                }
                const headers = { "Content-Type": "application/json" };
                if (reply.body.retry_after) headers["Retry-After"] = String(reply.body.retry_after);
                resolve(new Response(JSON.stringify(reply.body), { status: reply.status, headers }));
            });
            try {
                send({ id, method, path: url.pathname, fresh: url.searchParams.get("fresh") === "1", body });
            } catch (err) {
                finish();
                reject(err);
            }
        });
    }

    channel.onmessage = ({ data }) => {
        const reply = JSON.parse(data);
        pending.get(reply.id)?.(reply);
    };
    window.SweepyAndroid = Object.freeze({
        request,
        saveJson: (filename, json) => send({ action: "save", filename, json }),
        openLatestReleasePage: () => send({ action: "release" }),
        openUnknownSourcesSettings: () => send({ action: "settings" }),
    });
})();
