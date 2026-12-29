// Dorra SEO build step. Runs automatically on every deploy (see "build" in package.json):
//   node scripts/seo.mjs pre   -> before the build: product photos as files, Google product feed, sitemap, robots.txt
//   node scripts/seo.mjs post  -> after the build: a ready-made page (title, description, product data) for every link
// It reads the catalog straight from src/App.jsx, so new or changed products are picked up on the next deploy.
// It can never stop a deploy: any problem is printed and the site still builds normally.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mode = process.argv[2] || "pre";
const SITE = "https://dorrastone.shop";

function grab(src, start, endMarker) {
  const i = src.indexOf(start);
  if (i < 0) throw new Error("Could not find " + start);
  const j = src.indexOf(endMarker, i);
  if (j < 0) throw new Error("Could not find the end of " + start);
  const text = src.slice(i + start.length - 1, j + endMarker.length - 1 + (endMarker.length > 1 ? 1 : 0));
  const lf = /const MEN_LAUNCH=(true|false)/.exec(src);
  return new Function("const MEN_LAUNCH=" + (lf ? lf[1] : "false") + "; return " + text.replace(/;\s*$/, ""))();
}
function load() {
  const src = fs.readFileSync(path.join(root, "src/App.jsx"), "utf8");
  const IMGS = grab(src, "const IMGS={", "\n};");
  const CATALOG = grab(src, "const CATALOG=[", "\n];");
  const PAGE_META = grab(src, "const PAGE_META={", "\n};");
  const PAGE_PATHS = grab(src, "const PAGE_PATHS={", "};");
  return { IMGS, CATALOG, PAGE_META, PAGE_PATHS };
}
const slugify = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, "and").replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const imgExt = (u) => { const m = /^data:image\/([a-z0-9+]+);/i.exec(u || ""); const t = (m ? m[1] : "jpeg").toLowerCase(); return t === "jpeg" ? "jpg" : t === "svg+xml" ? "svg" : t; };
const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const dn = (s) => String(s).replace(/Crystal Quartz/g, "Decorative Crystal");
const CATEGORY = {
  Ring: ["Apparel & Accessories > Jewelry > Rings", "Jewelry > Rings"],
  Necklace: ["Apparel & Accessories > Jewelry > Necklaces", "Jewelry > Necklaces"],
  Bracelet: ["Apparel & Accessories > Jewelry > Bracelets", "Jewelry > Bracelets"],
  Earring: ["Apparel & Accessories > Jewelry > Earrings", "Jewelry > Earrings"],
};

function prepare(data) {
  const products = data.CATALOG.filter((p) => !p.hidden && p.price != null).map((p) => {
    const slug = slugify(p.name);
    const keys = ["img", "img2", "img3", "img4", "img5", "img6"].map((k) => p[k]).filter((k) => k && data.IMGS[k]);
    const images = keys.map((k, i) => ({ key: k, file: slug + "-" + (i + 1) + "." + imgExt(data.IMGS[k]) }));
    return { ...p, slug, images };
  });
  const seen = new Set();
  for (const p of products) { if (seen.has(p.slug)) throw new Error("Two products share the link name " + p.slug); seen.add(p.slug); }
  return products;
}
const imgUrl = (f) => SITE + "/img/products/" + f;
const jsonLd = (p) => !p.images.length ? null : {
  "@context": "https://schema.org", "@type": "Product", name: p.name, image: p.images.map((i) => imgUrl(i.file)),
  description: p.desc || p.name, sku: p.slug, brand: { "@type": "Brand", name: "Dorra" },
  offers: { "@type": "Offer", url: SITE + "/products/" + p.slug, priceCurrency: "EGP", price: String(p.price), availability: "https://schema.org/InStock", itemCondition: "https://schema.org/NewCondition" },
};

function pre() {
  const data = load();
  const products = prepare(data);
  const pub = path.join(root, "public");
  const imgDir = path.join(pub, "img", "products");
  fs.rmSync(imgDir, { recursive: true, force: true });
  fs.mkdirSync(imgDir, { recursive: true });
  let nImg = 0;
  for (const p of products) for (const im of p.images) {
    const m = /^data:image\/[a-z0-9+.-]+;base64,(.+)$/is.exec(data.IMGS[im.key]);
    if (!m) continue;
    fs.writeFileSync(path.join(imgDir, im.file), Buffer.from(m[1], "base64")); nImg++;
  }
  // Google product feed (RSS 2.0 with Google's g: fields). Products with no photo are left out.
  const items = [];
  const skipped = [];
  for (const p of products) {
    if (!p.images.length) { skipped.push(p.name); continue; }
    const cat = CATEGORY[p.type] || null;
    const stones = [...new Set(p.stones || [])].slice(0, 3).map(dn);
    const label = p.stoneLabel || stones.join(", ");
    const title = p.type === "Care" ? p.name + " - copper care tin, polishing cloth and care card" : p.name + " - Handmade Copper " + (p.type || "Jewelry") + (label ? " with " + label : "");
    const lines = [
      "<item>",
      "<g:id>" + esc(p.slug) + "</g:id>",
      "<title>" + esc(title.slice(0, 150)) + "</title>",
      "<description>" + esc(String(p.desc || p.name).slice(0, 4900)) + "</description>",
      "<link>" + SITE + "/products/" + p.slug + "</link>",
      "<g:image_link>" + imgUrl(p.images[0].file) + "</g:image_link>",
      ...p.images.slice(1, 11).map((i) => "<g:additional_image_link>" + imgUrl(i.file) + "</g:additional_image_link>"),
      "<g:availability>in_stock</g:availability>",
      "<g:price>" + Number(p.price).toFixed(2) + " EGP</g:price>",
      "<g:brand>Dorra</g:brand>",
      "<g:condition>new</g:condition>",
      "<g:identifier_exists>no</g:identifier_exists>",
      "<g:material>Copper</g:material>",
      ...(cat ? ["<g:google_product_category>" + esc(cat[0]) + "</g:google_product_category>", "<g:product_type>" + esc(cat[1]) + "</g:product_type>"] : []),
      "</item>",
    ];
    items.push(lines.join("\n"));
  }
  fs.writeFileSync(path.join(pub, "google-feed.xml"),
    '<?xml version="1.0" encoding="UTF-8"?>\n<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">\n<channel>\n<title>Dorra</title>\n<link>' + SITE + '</link>\n<description>Handcrafted copper and natural stone jewelry, made by hand in Egypt.</description>\n' + items.join("\n") + "\n</channel>\n</rss>\n");
  // Sitemap
  const today = new Date().toISOString().slice(0, 10);
  const skip = new Set(["customize", "set", "mens"]);
  const pages = Object.entries(data.PAGE_PATHS).filter(([k]) => !skip.has(k)).map(([, v]) => v);
  const urls = [...pages.map((u) => SITE + (u === "/" ? "/" : u)), ...products.map((p) => SITE + "/products/" + p.slug)];
  fs.writeFileSync(path.join(pub, "sitemap.xml"),
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.map((u) => "<url><loc>" + u + "</loc><lastmod>" + today + "</lastmod></url>").join("\n") + "\n</urlset>\n");
  fs.writeFileSync(path.join(pub, "robots.txt"), "User-agent: *\nAllow: /\n\nSitemap: " + SITE + "/sitemap.xml\n");
  console.log("[seo] " + products.length + " products, " + nImg + " photo files, feed has " + items.length + " items" + (skipped.length ? " (left out, no photo: " + skipped.join(", ") + ")" : "") + ", sitemap has " + urls.length + " links");
}

function post() {
  const data = load();
  const products = prepare(data);
  const dist = path.join(root, "dist");
  const base = fs.readFileSync(path.join(dist, "index.html"), "utf8");
  const DEFAULT_SHARE = SITE + "/img/share-default.jpg";
  const build = ({ title, desc, url, ld, image, product }) => {
    let h = base.replace(/<title>[\s\S]*?<\/title>/i, "<title>" + esc(title) + "</title>");
    h = /<meta\s+name="description"[^>]*>/i.test(h) ? h.replace(/<meta\s+name="description"[^>]*>/i, '<meta name="description" content="' + esc(desc) + '" />') : h.replace("</head>", '<meta name="description" content="' + esc(desc) + '" />\n</head>');
    const extra = ['<link rel="canonical" href="' + url + '" />', '<meta property="og:title" content="' + esc(title) + '" />', '<meta property="og:description" content="' + esc(desc) + '" />', '<meta property="og:url" content="' + url + '" />',
      '<meta property="og:type" content="' + (product ? "product" : "website") + '" />', '<meta property="og:site_name" content="Dorra" />',
      '<meta property="og:image" content="' + (image || DEFAULT_SHARE) + '" />', '<meta property="og:image:alt" content="' + esc(product ? title.split(" | ")[0] + " by Dorra" : "Dorra handcrafted jewelry") + '" />',
      image ? '<meta property="og:image:width" content="600" />\n<meta property="og:image:height" content="600" />' : '<meta property="og:image:width" content="1200" />\n<meta property="og:image:height" content="630" />',
      '<meta name="twitter:card" content="' + (image ? "summary" : "summary_large_image") + '" />', '<meta name="twitter:image" content="' + (image || DEFAULT_SHARE) + '" />'];
    if (ld) extra.push('<script type="application/ld+json" id="dorra-jsonld">' + JSON.stringify(ld).replace(/</g, "\\u003c") + "</script>");
    return h.replace("</head>", extra.join("\n") + "\n</head>");
  };
  const write = (rel, html) => { const dir = path.join(dist, rel); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, "index.html"), html); };
  let n = 0;
  fs.writeFileSync(path.join(dist, "index.html"), build({ title: data.PAGE_META.home[0], desc: data.PAGE_META.home[1], url: SITE + "/" }));
  for (const [key, p] of Object.entries(data.PAGE_PATHS)) {
    if (key === "home" || !data.PAGE_META[key]) continue;
    write(p.replace(/^\//, ""), build({ title: data.PAGE_META[key][0], desc: data.PAGE_META[key][1], url: SITE + p })); n++;
  }
  for (const p of products) {
    write("products/" + p.slug, build({ title: p.name + " | Dorra Handcrafted Jewelry", desc: String(p.desc || p.name).slice(0, 200), url: SITE + "/products/" + p.slug, ld: jsonLd(p), product: true, image: p.images.length ? imgUrl(p.images[0].file) : null })); n++;
  }
  console.log("[seo] wrote " + (n + 1) + " ready-made pages");
}

try { mode === "post" ? post() : pre(); } catch (e) { console.log("[seo] skipped (" + mode + "): " + e.message); }
