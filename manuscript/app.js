/* Manuscript Formatter for Novelists — app.js
 * Pure formatting logic (no DOM) lives in this file so it can be
 * unit-tested with node. Browser glue is at the bottom, guarded so
 * `node app.js` / `node test.js` only runs the pure functions.
 * Works offline. No external dependencies.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.ManuscriptFormatter = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CHAPTER_WORDS = {
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
    eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
    fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
    nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50
  };

  /* ---------- word count ---------- */
  function wordCount(text) {
    if (!text) return 0;
    var words = text.replace(/[#*_\-\u2014]/g, ' ')
      .trim().split(/\s+/).filter(Boolean);
    return words.length;
  }

  function pageCount(words, wordsPerPage) {
    var wpp = wordsPerPage || 250; // double-spaced 12pt page ≈ 250 words
    if (!words) return 0;
    return Math.max(1, Math.ceil(words / wpp));
  }

  /* ---------- chapter detection ---------- */
  // Matches: "Chapter 1", "CHAPTER ONE", "Chapter Three: The Storm",
  // "Chapter 12 — Home", "Chap. 4". Returns null for anything else.
  var CHAPTER_RE = /^\s*(?:chapter|chap\.?)\s+([0-9]+|[a-z]+)\b(.*)$/i;
  function parseChapterHeading(line) {
    if (!line) return null;
    var m = line.trim().match(CHAPTER_RE);
    if (!m) return null;
    var raw = m[1].toLowerCase();
    var num = null;
    if (/^[0-9]+$/.test(raw)) num = parseInt(raw, 10);
    else if (CHAPTER_WORDS[raw] !== undefined) num = CHAPTER_WORDS[raw];
    else return null; // e.g. "Chapter House" is not a chapter heading
    var rest = (m[2] || '').replace(/^[:\-–—\s]+/, '').trim();
    return { number: num, title: rest, heading: line.trim() };
  }

  function detectChapters(text) {
    var chapters = [];
    if (!text) return chapters;
    var lines = text.split(/\r?\n/);
    var current = null;
    lines.forEach(function (line, i) {
      var h = parseChapterHeading(line);
      if (h) {
        if (current) current.endLine = i - 1;
        current = {
          number: h.number, title: h.title,
          heading: h.heading, startLine: i, endLine: lines.length - 1,
          text: ''
        };
        chapters.push(current);
      } else if (current) {
        current.text += line + '\n';
      }
    });
    chapters.forEach(function (c) {
      // Word count excludes the heading line itself.
      c.wordCount = wordCount(c.text);
      c.label = 'Chapter ' + c.number + (c.title ? ': ' + c.title : '');
    });
    return chapters;
  }

  /* ---------- scene breaks ---------- */
  // A scene-break line is *** / * * * / --- / ___ / ### (any run of
  // those marks, optionally spaced). Two or more blank lines in a row
  // between paragraphs also mark a scene change.
  var SCENE_RE = /^\s*(?:\*\s*){3,}\s*$|^\s*(?:-\s*){3,}\s*$|^\s*(?:_\s*){3,}\s*$|^\s*#{2,}\s*$/;
  function isSceneBreakLine(line) { return SCENE_RE.test(line); }

  function normalizeSceneBreaks(text) {
    if (!text) return '';
    var lines = text.split(/\r?\n/);
    var out = [];
    var blankRun = 0;
    lines.forEach(function (line) {
      if (isSceneBreakLine(line)) { out.push('#'); blankRun = 0; return; }
      if (line.trim() === '') {
        blankRun++;
        // First blank line = paragraph gap (kept as one blank line).
        // Second consecutive blank line = a scene change.
        if (blankRun === 1) out.push('');
        else if (blankRun === 2) out.push('#');
        return;
      }
      blankRun = 0;
      out.push(line);
    });
    // Drop a leading/trailing '#' and collapse duplicates.
    var cleaned = [];
    out.forEach(function (l) {
      if (l === '#' && (cleaned.length === 0)) return;
      if (l === '#' && cleaned[cleaned.length - 1] === '#') return;
      cleaned.push(l);
    });
    while (cleaned.length && cleaned[cleaned.length - 1] === '#') cleaned.pop();
    while (cleaned.length && cleaned[0] === '#') cleaned.shift();
    return cleaned.join('\n');
  }

  /* ---------- quotes, spacing, dashes ---------- */
  function curlyQuotes(text) {
    if (!text) return '';
    var out = '';
    var openDouble = true, openSingle = true;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      var prev = i > 0 ? text[i - 1] : '';
      var next = i + 1 < text.length ? text[i + 1] : '';
      if (ch === '"') { out += openDouble ? '\u201C' : '\u201D'; openDouble = !openDouble; }
      else if (ch === "'") {
        // Apostrophe: between two letters, or after a letter at a word end.
        if (/[A-Za-z]/.test(prev) && /[A-Za-z]/.test(next)) out += '\u2019';
        else if (/[A-Za-z]/.test(prev) && !/[A-Za-z]/.test(next)) out += '\u2019';
        else { out += openSingle ? '\u2018' : '\u2019'; openSingle = !openSingle; }
      } else out += ch;
    }
    return out;
  }

  function fixDoubleSpaces(text) {
    if (!text) return '';
    return text.replace(/[ \t]{2,}/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n');
  }

  function normalizeEmDashes(text) {
    if (!text) return '';
    return text
      .replace(/\s*---\s*/g, '\u2014')
      .replace(/\s--\s/g, ' \u2014 ')
      .replace(/(\w)--(\w)/g, '$1\u2014$2')
      .replace(/(\w) - (\w)/g, '$1 \u2014 $2');
  }

  /* ---------- headers / title page ---------- */
  function buildHeader(surname, title, pageNum) {
    var s = (surname || 'Surname').trim();
    var t = (title || 'Title').trim();
    return s + ' / ' + t + ' / ' + pageNum;
  }

  function buildTitlePage(meta, words) {
    meta = meta || {};
    return {
      title: (meta.title || 'Untitled').trim(),
      byline: 'by ' + (meta.author || 'Author Name').trim(),
      wordCount: words,
      wordCountText: words.toLocaleString('en-GB') + ' words (approx.)',
      contact: [
        meta.author || 'Author Name',
        meta.address || '',
        meta.email || '',
        meta.phone || ''
      ].filter(Boolean).join('\n')
    };
  }

  /* ---------- full pipeline ---------- */
  function cleanText(text) {
    var t = (text || '').replace(/\r\n?/g, '\n');
    t = normalizeSceneBreaks(t);
    t = curlyQuotes(t);
    t = fixDoubleSpaces(t);
    t = normalizeEmDashes(t);
    return t;
  }

  function escapeHtml(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // Returns the formatted manuscript body as HTML fragments:
  // centred chapter headings, centred "#" scene breaks, indented paragraphs.
  function formatBodyHtml(text) {
    var t = cleanText(text);
    var lines = t.split('\n');
    var html = [];
    var para = [];
    function flushPara() {
      if (!para.length) return;
      var joined = para.join(' ').trim();
      if (joined) html.push('<p class="mf-para">' + escapeHtml(joined) + '</p>');
      para = [];
    }
    lines.forEach(function (line) {
      var trimmed = line.trim();
      if (trimmed === '') { flushPara(); return; }
      if (trimmed === '#') { flushPara(); html.push('<p class="mf-scene">#</p>'); return; }
      var h = parseChapterHeading(trimmed);
      if (h) { flushPara(); html.push('<p class="mf-chapter">' + escapeHtml(trimmed) + '</p>'); return; }
      para.push(trimmed);
    });
    flushPara();
    return html.join('\n');
  }

  function formatManuscript(text, meta) {
    meta = meta || {};
    var cleaned = cleanText(text);
    var chapters = detectChapters(cleaned);
    var words = wordCount(cleaned);
    return {
      cleaned: cleaned,
      bodyHtml: formatBodyHtml(text),
      chapters: chapters,
      wordCount: words,
      pageCount: pageCount(words),
      titlePage: buildTitlePage(meta, words),
      header: function (n) { return buildHeader(meta.surname, meta.title, n); }
    };
  }

  // Word-compatible HTML (.doc) — opens in Microsoft Word.
  function buildDocHtml(text, meta) {
    meta = meta || {};
    var f = formatManuscript(text, meta);
    var tp = f.titlePage;
    var contact = tp.contact.split('\n').map(function (l) {
      return '<p style="margin:0">' + escapeHtml(l) + '</p>';
    }).join('\n');
    var headerText = escapeHtml(buildHeader(meta.surname, meta.title, 1));
    return '<!DOCTYPE html>\n<html xmlns:o="urn:schemas-microsoft-com:office:office" '
      + 'xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">\n'
      + '<head><meta charset="utf-8"><title>' + escapeHtml(tp.title) + '</title>\n'
      + '<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View></w:WordDocument></xml><![endif]-->\n'
      + '<style>@page{size:Letter;margin:1in;}'
      + 'body{font-family:"Times New Roman",serif;font-size:12pt;line-height:2;}'
      + 'p{margin:0;text-indent:0.5in;}'
      + 'p.chapter,p.scene{text-align:center;text-indent:0;}'
      + 'p.scene{margin:12pt 0;}'
      + 'p.titlepage{text-align:center;text-indent:0;}</style></head>\n<body>\n'
      + '<p class="titlepage"><br><br><br><b>' + escapeHtml(tp.title.toUpperCase()) + '</b></p>\n'
      + '<p class="titlepage">' + escapeHtml(tp.byline) + '</p>\n'
      + '<p class="titlepage">' + escapeHtml(tp.wordCountText) + '</p>\n'
      + '<br><br><br>' + contact + '\n'
      + '<p style="page-break-before:always"></p>\n'
      + '<p style="text-align:right;text-indent:0">' + headerText + '</p>\n'
      + f.bodyHtml
        .replace(/class="mf-para"/g, '')
        .replace(/class="mf-chapter"/g, 'class="chapter"')
        .replace(/class="mf-scene"/g, 'class="scene"')
      + '\n</body></html>';
  }

  return {
    wordCount: wordCount, pageCount: pageCount,
    parseChapterHeading: parseChapterHeading, detectChapters: detectChapters,
    isSceneBreakLine: isSceneBreakLine, normalizeSceneBreaks: normalizeSceneBreaks,
    curlyQuotes: curlyQuotes, fixDoubleSpaces: fixDoubleSpaces,
    normalizeEmDashes: normalizeEmDashes,
    buildHeader: buildHeader, buildTitlePage: buildTitlePage,
    cleanText: cleanText, formatBodyHtml: formatBodyHtml,
    formatManuscript: formatManuscript, buildDocHtml: buildDocHtml,
    CHAPTER_WORDS: CHAPTER_WORDS
  };
});

/* ---------- browser glue (ignored by node) ---------- */
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  (function () {
    var MF = window.ManuscriptFormatter;
    var $ = function (id) { return document.getElementById(id); };
    var state = { text: '', meta: {} };

    function readMeta() {
      return {
        title: $('metaTitle').value, author: $('metaAuthor').value,
        surname: $('metaSurname').value, address: $('metaAddress').value,
        email: $('metaEmail').value, phone: $('metaPhone').value
      };
    }
    function wordLimit() {
      return document.body.getAttribute('data-lite') === 'true' ? 2000 : Infinity;
    }
    function render() {
      state.meta = readMeta();
      var raw = $('inputText').value;
      var limit = wordLimit();
      var words = MF.wordCount(raw);
      if (words > limit) {
        $('limitNote').textContent = 'Free sample limit: ' + limit.toLocaleString('en-GB')
          + ' words. Your text has ' + words.toLocaleString('en-GB')
          + ' words — only the first ' + limit.toLocaleString('en-GB') + ' are formatted.';
        $('limitNote').style.display = 'block';
        raw = raw.trim().split(/\s+/).slice(0, limit).join(' ');
      } else { $('limitNote').style.display = 'none'; }
      state.text = raw;
      var f = MF.formatManuscript(raw, state.meta);
      $('wordCount').textContent = f.wordCount.toLocaleString('en-GB');
      $('pageCount').textContent = f.pageCount;
      $('chapterCount').textContent = f.chapters.length;
      $('preview').innerHTML =
        '<div class="mf-titlepage"><h1>' + esc(f.titlePage.title) + '</h1>'
        + '<p>' + esc(f.titlePage.byline) + '</p><p>' + esc(f.titlePage.wordCountText) + '</p>'
        + '<p class="mf-contact">' + esc(f.titlePage.contact).replace(/\n/g, '<br>') + '</p></div>'
        + '<div class="mf-pagebreak"></div>'
        + '<p class="mf-running">' + esc(MF.buildHeader(state.meta.surname, state.meta.title, 1)) + '</p>'
        + f.bodyHtml;
      var list = $('chapterList');
      list.innerHTML = f.chapters.length
        ? f.chapters.map(function (c) {
            return '<li><span>' + esc(c.label) + '</span><span>'
              + c.wordCount.toLocaleString('en-GB') + ' words</span></li>';
          }).join('')
        : '<li><span>No chapters detected yet</span><span>—</span></li>';
      try { localStorage.setItem('mf-draft', $('inputText').value); } catch (e) {}
      try { localStorage.setItem('mf-meta', JSON.stringify(state.meta)); } catch (e) {}
    }
    function esc(s) {
      return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
    function download(name, content, type) {
      var blob = new Blob([content], { type: type });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    }
    function printHtml() {
      var f = MF.formatManuscript(state.text, state.meta);
      return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>'
        + esc(f.titlePage.title) + ' — Formatted Manuscript</title><style>'
        + '@page{size:Letter;margin:1in;}'
        + 'body{font-family:"Times New Roman",serif;font-size:12pt;line-height:2;color:#000;}'
        + 'p{margin:0;text-indent:0.5in;}'
        + '.mf-chapter,.mf-scene{text-align:center;text-indent:0;}'
        + '.mf-scene{margin:12pt 0;}'
        + '.mf-titlepage{text-align:center;padding-top:2in;}'
        + '.mf-titlepage h1{font-size:12pt;text-transform:uppercase;}'
        + '.mf-running{text-align:right;text-indent:0;}'
        + '</style></head><body>'
        + '<div class="mf-titlepage"><h1>' + esc(f.titlePage.title) + '</h1><p>'
        + esc(f.titlePage.byline) + '</p><p>' + esc(f.titlePage.wordCountText) + '</p>'
        + '<p>' + esc(f.titlePage.contact).replace(/\n/g, '<br>') + '</p></div>'
        + '<div style="page-break-before:always"></div>'
        + '<p class="mf-running">' + esc(MF.buildHeader(state.meta.surname, state.meta.title, 1)) + '</p>'
        + f.bodyHtml + '</body></html>';
    }

    document.addEventListener('DOMContentLoaded', function () {
      // Restore saved draft, unless a sample was preloaded.
      var preloaded = $('inputText').value.trim().length > 0;
      if (!preloaded) {
        try {
          var saved = localStorage.getItem('mf-draft');
          if (saved) $('inputText').value = saved;
          var m = localStorage.getItem('mf-meta');
          if (m) { var meta = JSON.parse(m);
            ['Title', 'Author', 'Surname', 'Address', 'Email', 'Phone'].forEach(function (k) {
              var el = $('meta' + k); if (el && meta[k.toLowerCase()]) el.value = meta[k.toLowerCase()];
            });
          }
        } catch (e) {}
      }
      ['inputText', 'metaTitle', 'metaAuthor', 'metaSurname', 'metaAddress', 'metaEmail', 'metaPhone']
        .forEach(function (id) { $(id).addEventListener('input', render); });
      $('btnSample').addEventListener('click', function () {
        $('inputText').value = window.MF_SAMPLE || '';
        render();
      });
      $('btnClear').addEventListener('click', function () {
        $('inputText').value = ''; try { localStorage.removeItem('mf-draft'); } catch (e) {} render();
      });
      $('fileInput').addEventListener('change', function (e) {
        var file = e.target.files[0]; if (!file) return;
        var r = new FileReader();
        r.onload = function () { $('inputText').value = String(r.result || ''); render(); };
        r.readAsText(file);
      });
      $('btnPrint').addEventListener('click', function () {
        var w = window.open('', '_blank'); if (!w) { alert('Please allow pop-ups to export the print-ready file.'); return; }
        w.document.write(printHtml()); w.document.close(); w.focus(); w.print();
      });
      $('btnHtml').addEventListener('click', function () {
        download((state.meta.title || 'manuscript').replace(/[^\w\-]+/g, '-').toLowerCase() + '-formatted.html', printHtml(), 'text/html');
      });
      $('btnDoc').addEventListener('click', function () {
        download((state.meta.title || 'manuscript').replace(/[^\w\-]+/g, '-').toLowerCase() + '.doc', MF.buildDocHtml(state.text, state.meta), 'application/msword');
      });
      $('btnCopy').addEventListener('click', function () {
        var txt = MF.cleanText(state.text);
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(function () { $('btnCopy').textContent = 'Copied ✓'; setTimeout(function () { $('btnCopy').textContent = 'Copy formatted text'; }, 2000); });
        } else {
          $('inputText').select(); document.execCommand('copy');
        }
      });
      render();
    });
  })();
}
