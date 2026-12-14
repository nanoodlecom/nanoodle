#!/usr/bin/env node
// Generator for the per-language crawlable landing pages (offline, no deps).
//
// The editor at / switches languages on the client. These pages give readers
// a first example before the editor loads, even without JavaScript. Keep the
// self-canonical and reciprocal hreflang links. Commit the generated files.
//
// Keep the same register as the editor (es=tú, fr=vous, de=du, pt=você,
// ja=polite). ?lang=xx selects the language for this visit. The fragment
// selects the workflow. Neither starts a run.
//
// Run:  node scripts/gen-lang-pages.mjs           (writes into the repo root)
//       node scripts/gen-lang-pages.mjs <outDir>  (writes into <outDir>, used by the guard)
// The check-lang-pages.mjs guard regenerates into a temp dir and diffs, so the
// committed pages can never drift from this generator.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SITE = "https://nanoodle.com";
const OG_IMAGE = SITE + "/brand/nanoodle-v1.2.0/world-social.jpg"; // No English heading on translated pages.

// The full alternate cluster, shared by every page. `/` is the en member AND
// x-default; the same set is mirrored into index.html's <head> for reciprocity.
// Order here is the emit order (kept stable so the committed files are deterministic).
export const CLUSTER = [
  { hreflang: "en", href: SITE + "/" },
  { hreflang: "es", href: SITE + "/es/" },
  { hreflang: "fr", href: SITE + "/fr/" },
  { hreflang: "de", href: SITE + "/de/" },
  { hreflang: "pt", href: SITE + "/pt/" },
  { hreflang: "ja", href: SITE + "/ja/" },
  { hreflang: "x-default", href: SITE + "/" },
];

// Native language names for the footer "other languages" row + internal linking.
export const NATIVE = { en: "English", es: "Español", fr: "Français", de: "Deutsch", pt: "Português", ja: "日本語" };

// One copy table per language. Every string is hand-written in the target language.
export const PAGES = {
  es: {
    ogLocale: "es_ES",
    title: "Nanoodle · Crea flujos de trabajo en tu navegador",
    desc: "Une dos vídeos de un tren de juguete. Prueba el editor de Nanoodle en español, sin cuenta ni clave. El montaje se hace en tu navegador.",
    ogTitle: "Dos cámaras, un tren de juguete y tu primer montaje en Nanoodle",
    h1: "Une dos vídeos de un tren de juguete",
    tagline: "Cada bloque del editor hace una tarea. Aquí dos bloques aportan los vídeos y un tercero los une. Puedes probarlo gratis, sin cuenta ni clave.",
    imgAlt: "Logotipo de nanoodle y cinco cables de colores que llevan a los símbolos de texto, imagen, vídeo, audio y modelo 3D.",
    side: "El tren cruza la mesa de la cocina, visto de lado.",
    front: "La cámara baja a la altura de las vías y el tren se acerca.",
    open: "Abrir el ejemplo del tren",
    steps: [
      "Elige {sample} para cargar los dos vídeos.",
      "Pulsa {run} en la parte superior. Deja la pestaña a la vista.",
      "Reproduce el vídeo de {output} con sonido. La cámara cambia justo después de los cinco segundos. ¿Oyes las ruedas en ambas tomas?",
    ],
    watch: "Ver el resultado con subtítulos en inglés",
    faqQ: "¿Cuándo se paga?",
    faqA: "Este montaje se hace en tu navegador. Si ejecutas un modelo de NanoGPT, el editor envía los datos de ese paso a NanoGPT y la solicitud puede consumir saldo. Revisa los datos y el coste estimado antes de ejecutar el flujo.",
    more: "Más ejemplos en inglés",
    cta: "Abrir el editor",
    otherLabel: "Otros idiomas",
    legalLabel: "Aviso legal y privacidad",
    srcLabel: "Código abierto (MIT) — lee el código en GitHub",
    baseLabel: "Pagos para agentes en Base (en preparación)",
  },
  fr: {
    ogLocale: "fr_FR",
    title: "Nanoodle · Créez des séquences dans votre navigateur",
    desc: "Assemblez deux plans d’un train miniature dans l’éditeur Nanoodle en français. Le montage se fait dans votre navigateur, sans compte ni clé.",
    ogTitle: "Deux caméras et un train miniature pour votre premier montage dans Nanoodle",
    h1: "Assemblez deux plans d’un train miniature",
    tagline: "Dans l’éditeur, chaque bloc a un rôle. Ici, deux blocs fournissent chacun une vidéo et un troisième les assemble. Essayez gratuitement, sans compte ni clé.",
    imgAlt: "Logo de nanoodle et cinq câbles colorés reliés aux symboles de texte, d’image, de vidéo, de son et de modèle 3D.",
    side: "Vu de côté, le train traverse la table de la cuisine.",
    front: "La caméra descend au niveau des rails. Le train vient vers vous.",
    open: "Ouvrir l’exemple",
    steps: [
      "Choisissez {sample} pour charger les deux vidéos.",
      "En haut de l’écran, choisissez {run}. Gardez l’onglet visible.",
      "Lancez la lecture dans {output} et activez le son. Le plan change juste après cinq secondes. Entendez-vous les roues dans les deux plans ?",
    ],
    watch: "Voir le résultat avec les sous-titres en anglais",
    faqQ: "Quand faut-il payer ?",
    faqA: "Ce montage se fait dans votre navigateur. Si vous lancez un modèle de NanoGPT, l’éditeur envoie les données de cette étape à NanoGPT et la requête peut consommer vos crédits. Vérifiez les données et le coût estimé avant de lancer le traitement.",
    more: "Autres exemples en anglais",
    cta: "Ouvrir l’éditeur",
    otherLabel: "Autres langues",
    legalLabel: "Mentions légales et confidentialité",
    srcLabel: "Open source (MIT) — lisez le code sur GitHub",
    baseLabel: "Paiements des agents sur Base (en préparation)",
  },
  de: {
    ogLocale: "de_DE",
    title: "Nanoodle · Arbeitsabläufe im Browser erstellen",
    desc: "Verbinde zwei Aufnahmen einer Spielzeugeisenbahn im deutschen Nanoodle-Editor. Der Schnitt läuft im Browser. Du brauchst weder Konto noch API-Schlüssel.",
    ogTitle: "Zwei Kameras und eine Spielzeugeisenbahn für deinen ersten Filmschnitt mit Nanoodle",
    h1: "Mach aus zwei Aufnahmen einen Film",
    tagline: "Jeder Block im Editor hat eine Aufgabe. Hier liefern zwei Blöcke jeweils ein Video. Der dritte fügt beide zusammen. Probier es kostenlos ohne Konto oder API-Schlüssel aus.",
    imgAlt: "Das nanoodle-Logo und fünf farbige Kabel zu den Symbolen für Text, Bild, Video, Audio und 3D-Modell.",
    side: "Von der Seite siehst du den Zug über den Küchentisch fahren.",
    front: "Die Kamera wechselt auf Schienenhöhe. Der Zug kommt auf dich zu.",
    open: "Beispiel öffnen",
    steps: [
      "Wähle {sample}, um beide Videos zu laden.",
      "Klicke oben auf {run}. Lass den Tab im Vordergrund.",
      "Spiele das Video in {output} mit Ton ab. Kurz nach fünf Sekunden wechselt die Perspektive. Hörst du die Räder in beiden Aufnahmen?",
    ],
    watch: "Ergebnis mit englischen Untertiteln ansehen",
    faqQ: "Wann kostet es etwas?",
    faqA: "Dieser Schnitt läuft in deinem Browser. Wenn du ein Modell von NanoGPT ausführst, sendet der Editor die Eingaben für diesen Schritt an NanoGPT. Das kann Guthaben kosten. Prüfe vorher die Eingaben und die Kostenschätzung.",
    more: "Weitere Beispiele auf Englisch",
    cta: "Editor öffnen",
    otherLabel: "Andere Sprachen",
    legalLabel: "Rechtliches und Datenschutz",
    srcLabel: "Open Source (MIT) — lies den Code auf GitHub",
    baseLabel: "Agentenzahlungen auf Base (in Vorbereitung)",
  },
  pt: {
    ogLocale: "pt_BR",
    title: "Nanoodle · Crie fluxos de trabalho no navegador",
    desc: "Junte dois vídeos de um trem de brinquedo no editor do Nanoodle em português. A edição acontece no navegador, sem conta nem chave de API.",
    ogTitle: "Duas câmeras e um trem de brinquedo para a sua primeira edição no Nanoodle",
    h1: "Junte dois vídeos de um trem de brinquedo",
    tagline: "Cada bloco do editor tem uma função. Aqui, dois blocos fornecem um vídeo cada e o terceiro junta os dois. Experimente de graça, sem conta nem chave de API.",
    imgAlt: "Logotipo do nanoodle e cinco fios coloridos ligados aos símbolos de texto, imagem, vídeo, áudio e modelo 3D.",
    side: "Visto de lado, o trem atravessa a mesa da cozinha.",
    front: "A câmera desce até os trilhos e o trem vem na sua direção.",
    open: "Abrir o exemplo do trem",
    steps: [
      "Escolha {sample} para carregar os dois vídeos.",
      "Na parte de cima da tela, selecione {run}. Deixe a aba visível.",
      "Reproduza o vídeo em {output} com o som ligado. A câmera muda logo depois dos cinco segundos. Dá para ouvir as rodas nas duas cenas?",
    ],
    watch: "Ver o resultado com legendas em inglês",
    faqQ: "Quando há cobrança?",
    faqA: "Esta edição acontece no seu navegador. Ao executar um modelo do NanoGPT, o editor envia os dados dessa etapa ao NanoGPT e o pedido pode consumir seu saldo. Confira os dados e a estimativa de custo antes de executar o fluxo.",
    more: "Mais exemplos em inglês",
    cta: "Abrir o editor",
    otherLabel: "Outros idiomas",
    legalLabel: "Aviso legal e privacidade",
    srcLabel: "Código aberto (MIT) — leia o código no GitHub",
    baseLabel: "Pagamentos de agentes na Base (em preparação)",
  },
  ja: {
    ogLocale: "ja_JP",
    title: "Nanoodle · ブラウザでワークフローを作成",
    desc: "おもちゃの列車を撮った2本の動画を、Nanoodleの日本語エディターでつなげます。ブラウザで編集でき、アカウントもAPIキーも不要です。",
    ogTitle: "2つの角度から撮った列車の映像で、Nanoodleの動画編集を体験",
    h1: "おもちゃの列車の動画を2本つなげよう",
    tagline: "エディターでは、ブロックごとに役割が決まっています。今回は2つのブロックに動画を1本ずつ入れ、3つ目でつなげます。アカウントもAPIキーも使わずに無料で試せます。",
    imgAlt: "nanoodle のロゴと、テキスト、画像、動画、音声、3D モデルのアイコンにつながる5色の線。",
    side: "台所のテーブルを走る列車を横から見たところです。",
    front: "カメラが線路の高さに移り、列車が手前に向かってきます。",
    open: "列車のサンプルを開く",
    steps: [
      "「{sample}」を選んで、2本の動画を読み込みます。",
      "画面上部の「{run}」を押します。このタブを表示したままお待ちください。",
      "「{output}」の動画を音声付きで再生します。5秒を過ぎたところで画面が切り替わります。どちらの場面でも車輪の音が聞こえますか？",
    ],
    watch: "編集結果を英語字幕付きで見る",
    faqQ: "料金がかかるのはどんなときですか？",
    faqA: "今回の編集はブラウザ内で完結します。NanoGPTのモデルを実行すると、そのステップの入力内容がNanoGPTに送られ、残高が使われる場合があります。実行前に入力内容と見積額を確認してください。",
    more: "ほかのサンプルを見る（英語）",
    cta: "エディターを開く",
    otherLabel: "他の言語",
    legalLabel: "利用規約とプライバシー",
    srcLabel: "オープンソース（MIT）— コードは GitHub で",
    baseLabel: "Base でのエージェント支払い（準備中）",
  },
};

// Official profiles for the JSON-LD sameAs — mirrors index.html's list exactly.
export const SAME_AS = [
  "https://x.com/nanosapien1",
  "https://github.com/nanoodlecom",
  "https://github.com/nanoodlecom/nanoodle",
  "https://www.npmjs.com/package/nanoodle",
  "https://pypi.org/project/nanoodle/",
];

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Localized structured data per page: the same WebSite + SoftwareApplication pair
// index.html carries, but inLanguage pinned to THIS page's language and the
// description reusing the page's own localized meta description. JSON.stringify
// handles all escaping; JSON-LD data blocks are inert to CSP (never executed).
function jsonLd(code) {
  const p = PAGES[code];
  const url = `${SITE}/${code}/`;
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${url}#website`,
        "url": url,
        "name": "nanoodle",
        "inLanguage": code,
        "description": p.desc,
        "sameAs": SAME_AS,
      },
      {
        "@type": "SoftwareApplication",
        "name": "nanoodle",
        "url": SITE + "/",
        "applicationCategory": "DeveloperApplication",
        "operatingSystem": "Web",
        "inLanguage": code,
        "description": p.desc,
        "offers": { "@type": "Offer", "price": "0", "priceCurrency": "USD" },
        "sameAs": SAME_AS,
      },
    ],
  };
  return `<script type="application/ld+json">\n${JSON.stringify(data, null, 2)}\n</script>`;
}

function altLinks() {
  return CLUSTER.map((c) => `<link rel="alternate" hreflang="${c.hreflang}" href="${c.href}" />`).join("\n");
}

// The footer "other languages" row: current language bold, the rest link out.
function otherLangs(code) {
  return ["en", "es", "fr", "de", "pt", "ja"]
    .map((c) => {
      const href = c === "en" ? "/" : `/${c}/`;
      if (c === code) return `<strong>${esc(NATIVE[c])}</strong>`;
      return `<a href="${href}" lang="${c}">${esc(NATIVE[c])}</a>`;
    })
    .join(" · ");
}

// Use the same two stills and button names the reader sees in the editor.
// The stills are keyed by the input bytes in sync-examples.mjs.
const editor = fs.readFileSync(path.join(root, "index.html"), "utf8");
const previews = JSON.parse(editor.match(/const INPUT_PREVIEWS = (\{[\s\S]*?\n\});/)[1]);
const photo = name => "/" + previews["examples/practice/" + name].poster;

function instructions(code, steps) {
  const block = editor.split("I18N-MAPS-BEGIN")[1].split("I18N-MAPS-END")[0];
  const language = block.split(`\n  ${code}:{`)[1].split("\n  }")[0];
  const labels = new Map();
  for (const match of language.matchAll(/^\s*"(Use sample|Run)"\s*:\s*("(?:[^"\\]|\\.)*")/gm)) {
    labels.set(match[1], JSON.parse(match[2]));
  }
  if (labels.size !== 2) throw new Error("Missing train controls for " + code);
  const tokens = {
    sample: `<strong>${esc(labels.get("Use sample"))}</strong>`,
    run: `<strong><span aria-hidden="true">▶</span> ${esc(labels.get("Run"))}</strong>`,
    output: '<strong lang="en">Both shots</strong>',
  };
  return steps.map(line => `<li>${esc(line).replace(/\{(sample|run|output)\}/g, (_, k) => tokens[k])}</li>`).join("\n    ");
}

export function renderPage(code) {
  const p = PAGES[code];
  if (!p) throw new Error("no copy table for " + code);
  const url = `${SITE}/${code}/`;
  return `<!doctype html>
<html lang="${code}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.desc)}" />

<!-- Open Graph -->
<meta property="og:type" content="website" />
<meta property="og:site_name" content="nanoodle" />
<meta property="og:locale" content="${p.ogLocale}" />
<meta property="og:title" content="${esc(p.ogTitle)}" />
<meta property="og:description" content="${esc(p.desc)}" />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="${OG_IMAGE}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="${esc(p.imgAlt)}" />

<!-- Twitter -->
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(p.ogTitle)}" />
<meta name="twitter:description" content="${esc(p.desc)}" />
<meta name="twitter:image" content="${OG_IMAGE}" />
<meta name="twitter:image:alt" content="${esc(p.imgAlt)}" />

<link rel="icon" href="/favicon.ico" sizes="any" />
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16.png" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<link rel="manifest" href="/site.webmanifest" />
<meta name="theme-color" content="#0b0d12" />
<link rel="canonical" href="${url}" />
${altLinks()}
${jsonLd(code)}
<style>
  :root{
    color-scheme: dark;
    --bg:#0b0d12; --panel:#12151d; --panel2:#171b25; --ink:#eef1f7; --dim:#aeb7c8; --muted:#c3c9d6;
    --line:#262c3a; --accent:#7c8cff; --accent2:#ff79c6;
  }
  *{box-sizing:border-box}
  html,body{margin:0}
  body{ background:var(--bg); color:var(--ink); min-height:100vh; display:flex; flex-direction:column; align-items:center;
        font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif; padding:2rem 1.1rem 3rem; }
  a{ color:var(--accent); text-decoration:underline } a:hover{ text-decoration-thickness:2px }
  :focus-visible{ outline:2px solid var(--accent); outline-offset:2px }
  main{ width:100%; max-width:660px }
  .logo{ font-weight:900; font-size:1.5rem; letter-spacing:.01em; margin:0 0 1.6rem }
  .logo .nano{ background:linear-gradient(90deg,#67e8f9,#7c8cff 70%); -webkit-background-clip:text; background-clip:text; color:transparent; }
  .logo .ui{ color:var(--dim); font-weight:700; font-size:.62rem; letter-spacing:.14em; margin-left:.35rem; vertical-align:.14em; text-transform:uppercase; }
  h1{ font-size:2rem; line-height:1.2; margin:0 0 .6rem; letter-spacing:-.01em }
  .tagline{ color:var(--muted); font-size:1.05rem; margin:0 0 1.6rem }
  .shots{ display:grid; gap:.8rem; grid-template-columns:repeat(2,minmax(0,1fr)); margin-bottom:1.2rem }
  figure{ margin:0 }
  img{ display:block; width:100%; height:auto; border-radius:.65rem }
  figcaption{ margin-top:.4rem; color:var(--muted); font-size:.95rem; line-height:1.45 }
  ol{ padding-inline-start:1.4rem; margin:0 0 .95rem }
  li + li{ margin-top:.5rem }
  @media (max-width:30rem){ .shots{ grid-template-columns:1fr } h1{ font-size:1.65rem } }
  @media (forced-colors:active){ .logo .nano{ -webkit-text-fill-color:CanvasText } .cta{ border:1px solid LinkText } }
  p{ color:var(--ink); margin:0 0 1.1rem }
  .faq{ background:var(--panel); border:1px solid var(--line); border-radius:.7rem; padding:.9rem 1.1rem; margin:.4rem 0 1.8rem }
  .faq .q{ font-weight:700; margin:0 0 .3rem } .faq .a{ color:var(--muted); margin:0 }
  .cta{ display:inline-block; text-decoration:none; background:linear-gradient(90deg,var(--accent),var(--accent2)); color:#0b0d12;
        font-weight:800; font-size:1.05rem; padding:.8rem 1.15rem; border-radius:.6rem; }
  .cta:hover{ text-decoration:none; filter:brightness(1.05) }
  footer{ margin-top:2.4rem; color:var(--dim); font-size:.92rem; line-height:1.95 }
  footer a{ color:var(--dim) } footer a:hover{ color:var(--ink) }
  footer .langs strong{ color:var(--ink) }
  footer .sep{ margin:0 .5rem; opacity:.5 }
</style>
<link rel="stylesheet" href="/brand/nanoodle-v1.0.0/public-pages.css" />
</head>
<body>
<main>
  <p class="logo"><span><span class="nano">nano</span>odle</span></p>
  <h1>${esc(p.h1)}</h1>
  <p class="tagline">${esc(p.tagline)}</p>
  <p><a class="cta" href="/?lang=${code}#library=join-two-shots">${esc(p.open)}&nbsp;→</a></p>
  <ol>
    ${instructions(code, p.steps)}
  </ol>
  <div class="shots">
    <figure>
      <img src="${photo("cam-a-take-grok.mp4")}" width="480" height="272" alt="" />
      <figcaption>${esc(p.side)}</figcaption>
    </figure>
    <figure>
      <img src="${photo("cam-c-h3lite.mp4")}" width="480" height="266" alt="" />
      <figcaption>${esc(p.front)}</figcaption>
    </figure>
  </div>
  <p><a href="/guide/local-edits#join-two-shots" hreflang="en">${esc(p.watch)}</a></p>
  <div class="faq">
    <p class="q">${esc(p.faqQ)}</p>
    <p class="a">${esc(p.faqA)}</p>
  </div>
  <p><a href="/?lang=${code}">${esc(p.cta)}</a> · <a href="/guide/examples/" hreflang="en">${esc(p.more)}</a></p>
  <footer>
    <div class="langs">${p.otherLabel}: ${otherLangs(code)}</div>
    <div><a href="/base">${esc(p.baseLabel)}</a></div>
    <div><a href="https://github.com/nanoodlecom/nanoodle" target="_blank" rel="noopener">${esc(p.srcLabel)}</a></div>
    <div><a href="/legal">${esc(p.legalLabel)}</a></div>
  </footer>
</main>
</body>
</html>
`;
}

// --- CLI ------------------------------------------------------------------
// Only write files when run directly (not when imported by the guard).
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const outDir = process.argv[2] ? path.resolve(process.argv[2]) : root;
  for (const code of Object.keys(PAGES)) {
    const dir = path.join(outDir, code);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.html"), renderPage(code));
    console.log("wrote " + path.join(code, "index.html"));
  }
}
