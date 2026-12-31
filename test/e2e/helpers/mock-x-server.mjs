import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";

function createSelfSignedCert() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "clean-x-links-cert-"));
  const keyPath = path.join(tmpDir, "key.pem");
  const certPath = path.join(tmpDir, "cert.pem");

  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      keyPath,
      "-out",
      certPath,
      "-days",
      "1",
      "-subj",
      "/CN=x.com",
      "-addext",
      "subjectAltName=DNS:x.com,DNS:www.x.com,DNS:mobile.x.com,DNS:twitter.com,DNS:www.twitter.com,DNS:mobile.twitter.com,DNS:m.twitter.com,DNS:example.com,IP:127.0.0.1",
    ],
    { stdio: "pipe" }
  );

  return {
    key: fs.readFileSync(keyPath, "utf8"),
    cert: fs.readFileSync(certPath, "utf8"),
    cleanup: () => fs.rmSync(tmpDir, { recursive: true, force: true }),
  };
}

function renderFixtureHtml(reqUrl) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Mock X Page</title>
</head>
<body>
  <h1 id="page-title">Mock X</h1>
  <div id="server-url">${reqUrl.replace(/</g, "&lt;")}</div>

  <input id="copy-input" type="text" value="" style="width: 600px" />
  <button id="btn-write-text" type="button">Copy via writeText</button>
  <button id="btn-write-item" type="button">Copy via ClipboardItem</button>
  <button id="btn-copy-textarea" type="button">Copy via execCommand textarea</button>
  <button id="btn-copy-setdata" type="button">Copy via copy event setData</button>

  <input id="push-input" type="text" value="" style="width: 600px" />
  <button id="btn-push-state" type="button">SPA pushState</button>

  <button id="btn-read-clipboard" type="button">Read clipboard</button>
  <pre id="clipboard-result"></pre>
  <pre id="status-log"></pre>

  <script>
    const copyInput = document.getElementById("copy-input");
    const pushInput = document.getElementById("push-input");
    const clipboardResult = document.getElementById("clipboard-result");
    const statusLog = document.getElementById("status-log");

    document.getElementById("btn-write-text").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(copyInput.value);
        statusLog.textContent = "writeText:ok";
      } catch (err) {
        statusLog.textContent = "writeText:err:" + err.message;
      }
    });

    document.getElementById("btn-write-item").addEventListener("click", async () => {
      try {
        const val = copyInput.value;
        const html = '<a href="' + val.replace(/&/g, "&amp;") + '">Post</a>';
        const item = new ClipboardItem({
          "text/plain": new Blob([val], { type: "text/plain" }),
          "text/html": new Blob([html], { type: "text/html" }),
        });
        await navigator.clipboard.write([item]);
        statusLog.textContent = "writeItem:ok";
      } catch (err) {
        statusLog.textContent = "writeItem:err:" + err.message;
      }
    });

    document.getElementById("btn-copy-textarea").addEventListener("click", () => {
      const ta = document.createElement("textarea");
      ta.value = copyInput.value;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      statusLog.textContent = "execCommandTextarea:" + ok;
    });

    document.getElementById("btn-copy-setdata").addEventListener("click", () => {
      const val = copyInput.value;
      function onCopy(e) {
        e.clipboardData.setData("text/plain", val);
        e.preventDefault();
      }
      document.addEventListener("copy", onCopy, { once: true });
      const ok = document.execCommand("copy");
      statusLog.textContent = "copySetData:" + ok;
    });

    document.getElementById("btn-push-state").addEventListener("click", () => {
      history.pushState({ fromTest: true }, "", pushInput.value);
      statusLog.textContent = "pushState:" + location.href;
    });

    document.getElementById("btn-read-clipboard").addEventListener("click", async () => {
      try {
        clipboardResult.textContent = await navigator.clipboard.readText();
        statusLog.textContent = "read:ok";
      } catch (err) {
        clipboardResult.textContent = "ERR:" + err.message;
        statusLog.textContent = "read:err:" + err.message;
      }
    });
  </script>
</body>
</html>`;
}

export async function startMockXServer() {
  const { key, cert, cleanup } = createSelfSignedCert();
  const requests = [];

  const httpsServer = https.createServer({ key, cert }, (req, res) => {
    const host = req.headers.host || "x.com";
    const fullUrl = `https://${host}${req.url}`;
    requests.push({ host, path: req.url, url: fullUrl });

    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(renderFixtureHtml(fullUrl));
  });

  await new Promise((resolve) => httpsServer.listen(0, "127.0.0.1", resolve));
  const httpsPort = httpsServer.address().port;

  const proxyServer = http.createServer((req, res) => {
    res.writeHead(400);
    res.end("Use HTTPS CONNECT");
  });

  proxyServer.on("connect", (req, clientSocket, head) => {
    const targetSocket = net.connect(httpsPort, "127.0.0.1", () => {
      clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head && head.length > 0) {
        targetSocket.write(head);
      }
      targetSocket.pipe(clientSocket);
      clientSocket.pipe(targetSocket);
    });

    targetSocket.on("error", () => clientSocket.destroy());
    clientSocket.on("error", () => targetSocket.destroy());
  });

  await new Promise((resolve) => proxyServer.listen(0, "127.0.0.1", resolve));
  const proxyPort = proxyServer.address().port;

  return {
    httpsPort,
    proxyPort,
    proxyUrl: `http://127.0.0.1:${proxyPort}`,
    requests,
    clearRequests() {
      requests.length = 0;
    },
    async close() {
      await new Promise((resolve) => proxyServer.close(resolve));
      await new Promise((resolve) => httpsServer.close(resolve));
      cleanup();
    },
  };
}
