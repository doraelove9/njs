/*!
 * NJS (Nihon/Next JS Cipher, DOM & File Utility) v1.2.0
 * GitHub Pages Ready Library
 * - njs.code[level](text) / njs.code.lv<N>(text) / njs.code(level, text)
 * - njs.decode[level](encoded) / njs.decode.lv<N>(encoded) / njs.decode(level, encoded)
 * - njs.cerror(message, type)
 * - njs.new.HTML(tagOrHtml, options) / njs.new.M.HTML(tagOrHtml, options, parent)
 * - njs.download(content, filename) / njs.download`file:"""...""":name.ext`
 * - njs.link.open(url) / njs.link.nopen(url)
 */
(function (globalScope) {
  "use strict";

  const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  const BASE62_MAP = Object.create(null);
  for (let i = 0; i < BASE62.length; i++) {
    BASE62_MAP[BASE62[i]] = i;
  }

  const NJS_MAGIC = 0x4e; // 'N'

  // UTF-8 Encoder / Decoder (Browser & Node compatible)
  const textEncoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
  const textDecoder = typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8", { fatal: true }) : null;

  function toUtf8Bytes(str) {
    if (textEncoder) {
      return Array.from(textEncoder.encode(str));
    }
    const utf8 = unescape(encodeURIComponent(str));
    const bytes = new Array(utf8.length);
    for (let i = 0; i < utf8.length; i++) {
      bytes[i] = utf8.charCodeAt(i);
    }
    return bytes;
  }

  function fromUtf8Bytes(bytes) {
    if (textDecoder) {
      return textDecoder.decode(new Uint8Array(bytes));
    }
    let bin = "";
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return decodeURIComponent(escape(bin));
  }

  // Deterministic PRNG (Mulberry32)
  function createPrng(seed) {
    let a = seed >>> 0;
    return function nextByte() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) & 0xff;
    };
  }

  function rotl8(byte, bits) {
    const b = bits & 7;
    return ((byte << b) | (byte >>> (8 - b))) & 0xff;
  }

  function rotr8(byte, bits) {
    const b = bits & 7;
    return ((byte >>> b) | (byte << (8 - b))) & 0xff;
  }

  // Base62 Encode (supports arbitrary byte arrays including leading 0x00)
  function encodeBase62(bytes) {
    if (bytes.length === 0) return "";
    const digits = [1];
    for (let i = 0; i < bytes.length; i++) {
      let carry = bytes[i];
      for (let j = 0; j < digits.length; j++) {
        carry += digits[j] * 256;
        digits[j] = carry % 62;
        carry = (carry / 62) | 0;
      }
      while (carry > 0) {
        digits.push(carry % 62);
        carry = (carry / 62) | 0;
      }
    }
    let out = "";
    for (let i = digits.length - 1; i >= 0; i--) {
      out += BASE62[digits[i]];
    }
    return out;
  }

  // Base62 Decode
  function decodeBase62(str) {
    if (typeof str !== "string" || str.length === 0) {
      throw new TypeError("NJS decode: 暗号文が空か文字列じゃないべ！");
    }
    const bytes = [0];
    for (let i = 0; i < str.length; i++) {
      const val = BASE62_MAP[str[i]];
      if (val === undefined) {
        throw new SyntaxError("NJS decode: 英数字以外の文字が入ってるはんで解読できね！");
      }
      let carry = val;
      for (let j = 0; j < bytes.length; j++) {
        carry += bytes[j] * 62;
        bytes[j] = carry & 0xff;
        carry >>>= 8;
      }
      while (carry > 0) {
        bytes.push(carry & 0xff);
        carry >>>= 8;
      }
    }
    bytes.reverse();
    if (bytes[0] !== 1) {
      throw new Error("NJS decode: 暗号データの形式が壊れてるみてだ！");
    }
    return bytes.slice(1);
  }

  // Error constructor map for njs.cerror
  const ERROR_TYPES = {
    Error: Error,
    TypeError: TypeError,
    ReferenceError: ReferenceError,
    SyntaxError: SyntaxError,
    RangeError: RangeError,
    URIError: URIError,
    EvalError: EvalError
  };

  /**
   * コンソールにエラーを出す関数
   * @param {string} message - エラー内容
   * @param {string} [type="Error"] - エラー形式 (TypeError, ReferenceError, SyntaxError, RangeError, Error など)
   * @returns {Error} 生成されたエラーオブジェクト
   */
  function cerror(message, type) {
    const errorTypeName = typeof type === "string" && type.trim() ? type.trim() : "Error";
    const errorMessage = message === undefined ? "" : String(message);
    const ErrorCtor = ERROR_TYPES[errorTypeName] || Error;
    const err = new ErrorCtor(errorMessage);

    if (!ERROR_TYPES[errorTypeName]) {
      err.name = errorTypeName;
    }

    if (typeof console !== "undefined" && typeof console.error === "function") {
      console.error(`[NJS ${err.name}] ${err.message}`, err);
    }
    return err;
  }

  function validateLevel(level) {
    const num = Number(level);
    if (!Number.isInteger(num) || num < 1 || num > 1000) {
      cerror(`難しさの数字は 1〜1000 の整数にしてけろ (受け取った値: ${level})`, "RangeError");
      return null;
    }
    return num;
  }

  function computeChecksum(bytes, level) {
    let sum = (NJS_MAGIC ^ (level & 0xff)) & 0xff;
    for (let i = 0; i < bytes.length; i++) {
      sum = (sum + ((bytes[i] * (i + 3)) & 0xff)) & 0xff;
      sum = rotl8(sum, 3);
    }
    return sum;
  }

  function encodeWithLevel(level, text) {
    const validLevel = validateLevel(level);
    if (validLevel === null) return null;

    if (typeof text !== "string") {
      cerror("njs.code には文字列を渡してけろ！", "TypeError");
      return null;
    }

    const rawBytes = toUtf8Bytes(text);
    const checksum = computeChecksum(rawBytes, validLevel);
    const data = [NJS_MAGIC, validLevel & 0xff, checksum].concat(rawBytes);

    const rounds = Math.min(validLevel, 64);
    for (let r = 1; r <= rounds; r++) {
      const seed = ((validLevel * 2654435761) ^ (r * 2246822519) ^ (data.length * 3266489917)) >>> 0;
      const rand = createPrng(seed);
      for (let i = 0; i < data.length; i++) {
        const k = rand();
        const rot = ((k + i + r) % 7) + 1;
        let b = data[i];
        b = (b + k + (i & 0xff)) & 0xff;
        b = rotl8(b, rot);
        b = b ^ k ^ ((r * 31) & 0xff);
        data[i] = b;
      }
    }

    return encodeBase62(data);
  }

  function decodeWithLevel(level, encoded) {
    const validLevel = validateLevel(level);
    if (validLevel === null) return null;

    if (typeof encoded !== "string") {
      cerror("njs.decode には暗号化された英数字の文字列を渡してけろ！", "TypeError");
      return null;
    }

    let data;
    try {
      data = decodeBase62(encoded.trim());
    } catch (e) {
      cerror(e.message, e.name || "Error");
      return null;
    }

    if (data.length < 3) {
      cerror("NJS decode: 暗号データが短すぎるべ！", "Error");
      return null;
    }

    const rounds = Math.min(validLevel, 64);
    for (let r = rounds; r >= 1; r--) {
      const seed = ((validLevel * 2654435761) ^ (r * 2246822519) ^ (data.length * 3266489917)) >>> 0;
      const rand = createPrng(seed);
      const keys = new Array(data.length);
      for (let i = 0; i < data.length; i++) {
        keys[i] = rand();
      }
      for (let i = 0; i < data.length; i++) {
        const k = keys[i];
        const rot = ((k + i + r) % 7) + 1;
        let b = data[i];
        b = b ^ k ^ ((r * 31) & 0xff);
        b = rotr8(b, rot);
        b = (b - k - (i & 0xff) + 512) & 0xff;
        data[i] = b;
      }
    }

    const magic = data[0];
    const encodedLevelLow = data[1];
    const checksum = data[2];
    const rawBytes = data.slice(3);

    if (magic !== NJS_MAGIC || encodedLevelLow !== (validLevel & 0xff)) {
      cerror(`難しさの数字(${validLevel})が違うか、NJSの暗号文じゃないみてだ！`, "Error");
      return null;
    }

    if (checksum !== computeChecksum(rawBytes, validLevel)) {
      cerror("チェックサムが合わね！暗号文が壊れてるか、難しさの数字が違うべ！", "Error");
      return null;
    }

    try {
      return fromUtf8Bytes(rawBytes);
    } catch (e) {
      cerror("UTF-8への復元に失敗したべ: " + e.message, "Error");
      return null;
    }
  }

  function createLevelNamespace(fn) {
    const baseFn = function (level, input) {
      return fn(level, input);
    };
    return new Proxy(baseFn, {
      get: function (target, prop) {
        if (prop in target) {
          return target[prop];
        }
        if (typeof prop === "string") {
          if (/^\d+$/.test(prop)) {
            const level = parseInt(prop, 10);
            return function (input) {
              return fn(level, input);
            };
          }
          const lvMatch = prop.match(/^(?:lv|level)_?(\d+)$/i);
          if (lvMatch) {
            const level = parseInt(lvMatch[1], 10);
            return function (input) {
              return fn(level, input);
            };
          }
        }
        return undefined;
      }
    });
  }

  // =========================================================================
  // njs.new.HTML / njs.new.M.HTML
  // =========================================================================
  function isDomNodeLike(obj) {
    return Boolean(obj && typeof obj === "object" && typeof obj.appendChild === "function");
  }

  function normalizeHtmlSnippet(raw) {
    let s = raw.trim();
    if (!s.startsWith("<")) {
      s = "<" + s;
    }
    if (!s.endsWith(">")) {
      s = s + ">";
    }
    return s;
  }

  function createHtmlElement(tagOrHtml, options) {
    if (typeof document === "undefined" || typeof document.createElement !== "function") {
      cerror("njs.new.HTML はブラウザ環境（document がある環境）で使ってけろ！", "ReferenceError");
      return null;
    }
    if (typeof tagOrHtml !== "string" || !tagOrHtml.trim()) {
      cerror("要素名（例: 'div', '<p class=\"root\">lool</p>'）を文字列で渡してけろ！", "TypeError");
      return null;
    }

    const input = tagOrHtml.trim();
    let el = null;

    // If input looks like an HTML snippet (contains '<', '>', or spaces/attributes), parse via <template>
    if (/[<>\s]/.test(input)) {
      const htmlString = normalizeHtmlSnippet(input);
      try {
        const tpl = document.createElement("template");
        tpl.innerHTML = htmlString;
        el = tpl.content && tpl.content.firstElementChild ? tpl.content.firstElementChild : null;
        if (!el) {
          cerror(`HTMLの解析に失敗したべ: ${input}`, "SyntaxError");
          return null;
        }
      } catch (e) {
        cerror(`HTMLの作成に失敗したべ: ${e.message}`, e.name || "SyntaxError");
        return null;
      }
    } else {
      try {
        el = document.createElement(input);
      } catch (e) {
        cerror(`要素名 '${input}' は作れねべ: ${e.message}`, e.name || "SyntaxError");
        return null;
      }
    }

    if (typeof options === "string" || typeof options === "number") {
      // Only overwrite text if snippet didn't already include inner content, or options was explicitly passed
      if (String(options).length > 0 && !/[<>]/.test(input)) {
        el.textContent = String(options);
      }
      return el;
    }

    if (options && typeof options === "object" && !isDomNodeLike(options)) {
      const keys = Object.keys(options);
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const val = options[key];
        if (val === undefined || val === null) continue;

        if (key === "text" || key === "textContent") {
          if (String(val).length > 0 || !/[<>]/.test(input)) {
            el.textContent = String(val);
          }
        } else if (key === "html" || key === "innerHTML") {
          el.innerHTML = String(val);
        } else if (key === "class" || key === "className") {
          el.className = String(val);
        } else if (key === "id") {
          el.id = String(val);
        } else if (key === "style") {
          if (typeof val === "string") {
            el.style.cssText = val;
          } else if (typeof val === "object") {
            Object.assign(el.style, val);
          }
        } else if (key === "parent") {
          // handled by M.HTML
        } else if (key.indexOf("on") === 0 && typeof val === "function") {
          el.addEventListener(key.slice(2).toLowerCase(), val);
        } else if (typeof el.setAttribute === "function") {
          el.setAttribute(key, String(val));
        }
      }
    }

    return el;
  }

  function createAndAppendHtmlElement(tagOrHtml, optionsOrParent, explicitParent) {
    let options = optionsOrParent;
    let targetParent = explicitParent;

    if (isDomNodeLike(optionsOrParent)) {
      targetParent = optionsOrParent;
      options = undefined;
    } else if (!targetParent && optionsOrParent && typeof optionsOrParent === "object" && isDomNodeLike(optionsOrParent.parent)) {
      targetParent = optionsOrParent.parent;
    }

    const el = createHtmlElement(tagOrHtml, options);
    if (!el) return null;

    if (!targetParent && typeof document !== "undefined") {
      targetParent = document.body || document.documentElement;
    }

    if (isDomNodeLike(targetParent)) {
      targetParent.appendChild(el);
    } else {
      cerror("append する先の親要素が見つからねべ！", "ReferenceError");
    }

    return el;
  }

  const newNamespace = {
    HTML: createHtmlElement,
    html: createHtmlElement,
    M: {
      HTML: createAndAppendHtmlElement,
      html: createAndAppendHtmlElement
    }
  };

  // =========================================================================
  // njs.download
  // =========================================================================
  const MIME_BY_EXT = {
    txt: "text/plain;charset=utf-8",
    html: "text/html;charset=utf-8",
    htm: "text/html;charset=utf-8",
    css: "text/css;charset=utf-8",
    js: "application/javascript;charset=utf-8",
    mjs: "application/javascript;charset=utf-8",
    json: "application/json;charset=utf-8",
    md: "text/markdown;charset=utf-8",
    csv: "text/csv;charset=utf-8",
    svg: "image/svg+xml;charset=utf-8",
    xml: "application/xml;charset=utf-8"
  };

  function inferMimeType(filename, explicitMime) {
    if (explicitMime) return explicitMime;
    const match = String(filename).toLowerCase().match(/\.([a-z0-9]+)$/);
    if (match && MIME_BY_EXT[match[1]]) {
      return MIME_BY_EXT[match[1]];
    }
    return "text/plain;charset=utf-8";
  }

  function parseFileDSL(dslText) {
    const trimmed = String(dslText).trim();
    const match = trimmed.match(/^file\s*:\s*"""([\s\S]*?)"""\s*:\s*([^\s:]+)$/);
    if (!match) return null;
    return {
      content: match[1],
      filename: match[2]
    };
  }

  /**
   * ファイルをダウンロードする関数
   * 使い方1: njs.download("コードの中身", "ファイル名.拡張子")
   * 使い方2: njs.download.file("コードの中身", "ファイル名.拡張子")
   * 使い方3: njs.download(`file:"""コードの中身""":ファイル名.拡張子`)
   */
  function downloadFile(contentOrDsl, filename, mimeType) {
    let content = contentOrDsl;
    let targetName = filename;

    if (Array.isArray(contentOrDsl) && Object.prototype.hasOwnProperty.call(contentOrDsl, "raw")) {
      let combined = "";
      for (let i = 0; i < contentOrDsl.length; i++) {
        combined += contentOrDsl[i];
        if (i + 1 < arguments.length) {
          combined += String(arguments[i + 1]);
        }
      }
      const parsed = parseFileDSL(combined);
      if (!parsed) {
        cerror('njs.download の書式は file:"""中身""":ファイル名.拡張子 にしてけろ！', "SyntaxError");
        return false;
      }
      content = parsed.content;
      targetName = parsed.filename;
    } else if (targetName === undefined && typeof contentOrDsl === "string") {
      const parsed = parseFileDSL(contentOrDsl);
      if (parsed) {
        content = parsed.content;
        targetName = parsed.filename;
      }
    }

    if (typeof targetName !== "string" || !targetName.trim()) {
      cerror("njs.download にはファイル名（例: 'app.js'）を渡してけろ！", "TypeError");
      return false;
    }

    const safeContent = content === undefined || content === null ? "" : String(content);
    const safeFilename = targetName.trim();
    const mime = inferMimeType(safeFilename, mimeType);

    if (typeof document === "undefined" || typeof Blob === "undefined" || typeof URL === "undefined") {
      cerror("njs.download はブラウザ環境で使ってけろ！", "ReferenceError");
      return false;
    }

    const blob = new Blob([safeContent], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = safeFilename;
    a.style.display = "none";
    (document.body || document.documentElement).appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);

    return true;
  }

  downloadFile.file = function (content, filename, mimeType) {
    return downloadFile(content, filename, mimeType);
  };
  downloadFile.parse = parseFileDSL;

  // =========================================================================
  // njs.link.open / njs.link.nopen
  // =========================================================================
  function validateLinkUrl(url) {
    if (typeof url !== "string" || !url.trim()) {
      cerror("njs.link には URL（例: 'https://example.com'）を渡してけろ！", "TypeError");
      return null;
    }
    const trimmed = url.trim();
    if (/^\s*javascript:/i.test(trimmed)) {
      cerror("javascript: URL は危ねはんで開けねべ！", "SyntaxError");
      return null;
    }
    return trimmed;
  }

  function openSameTab(url) {
    const validUrl = validateLinkUrl(url);
    if (!validUrl) return false;
    if (typeof window === "undefined" || !window.location) {
      cerror("njs.link.open はブラウザ環境で使ってけろ！", "ReferenceError");
      return false;
    }
    window.location.href = validUrl;
    return true;
  }

  function openNewTab(url) {
    const validUrl = validateLinkUrl(url);
    if (!validUrl) return false;
    if (typeof window === "undefined") {
      cerror("njs.link.nopen はブラウザ環境で使ってけろ！", "ReferenceError");
      return false;
    }
    const win = typeof window.open === "function" ? window.open(validUrl, "_blank", "noopener,noreferrer") : null;
    if (!win && typeof document !== "undefined" && typeof document.createElement === "function") {
      const a = document.createElement("a");
      a.href = validUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.style.display = "none";
      (document.body || document.documentElement).appendChild(a);
      a.click();
      a.remove();
    }
    return true;
  }

  const linkNamespace = {
    open: openSameTab,
    nopen: openNewTab
  };

  const njs = {
    version: "1.2.0",
    code: createLevelNamespace(encodeWithLevel),
    decode: createLevelNamespace(decodeWithLevel),
    cerror: cerror,
    new: newNamespace,
    download: downloadFile,
    link: linkNamespace
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = njs;
  }
  if (globalScope) {
    globalScope.njs = njs;
    globalScope.NJS = njs;
  }
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : this);
