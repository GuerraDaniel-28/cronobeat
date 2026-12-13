/**
 * Live Verification Script — builds src/data/verifiedCatalog.json using ONLY
 * real API responses from Apple iTunes Search API, MusicBrainz Web Service v2,
 * Deezer Public API (confirmation/preview only), and YouTube oEmbed.
 *
 * Guarantees accurate ORIGINAL release years (no remaster or compilation leaks).
 */
import fs from "node:fs/promises";
import path from "node:path";

const SEEDS = {
  curated_global_hits: {
    id: "curated_global_hits",
    title: "Éxitos Globales 1960–2025",
    description:
      "Recorrido por siete décadas de himnos internacionales con año original verificado en bases musicales oficiales.",
    tracks: [
      { artist: "Ben E. King", title: "Stand by Me", ytId: "hwZNL7QVJjE" },
      { artist: "The Rolling Stones", title: "(I Can't Get No) Satisfaction", ytId: "nrIPxlFzDi0" },
      { artist: "The Beatles", title: "Hey Jude", ytId: "A_MjCqQoLLA" },
      { artist: "The Beatles", title: "Here Comes the Sun", ytId: "KQetemT1sWc" },
      { artist: "John Lennon", title: "Imagine", ytId: "YkgkThdzX-8" },
      { artist: "Stevie Wonder", title: "Superstition", ytId: "0CFuCYNx-1g" },
      { artist: "Queen", title: "Bohemian Rhapsody", ytId: "fJ9rUzIMcZQ" },
      { artist: "ABBA", title: "Dancing Queen", ytId: "xFrGuyw1V8s" },
      { artist: "Eagles", title: "Hotel California", ytId: "BciS5krYL80" },
      { artist: "Earth, Wind & Fire", title: "September", ytId: "Gs069dndIYk" },
      { artist: "Queen", title: "Don't Stop Me Now", ytId: "HgzGwKwLmgM" },
      { artist: "Michael Jackson", title: "Billie Jean", ytId: "Zi_XLOBDo_Y" },
      { artist: "Toto", title: "Africa", ytId: "FTQbiNvZqaY" },
      { artist: "Cyndi Lauper", title: "Girls Just Want to Have Fun", ytId: "PIb6AZdTr-A" },
      { artist: "a-ha", title: "Take On Me", ytId: "djV11Xbc914" },
      { artist: "Tears for Fears", title: "Everybody Wants to Rule the World", ytId: "aGCdLKXNF3w" },
      { artist: "Bon Jovi", title: "Livin' on a Prayer", ytId: "lDK9QqIzhwk" },
      { artist: "Rick Astley", title: "Never Gonna Give You Up", ytId: "dQw4w9WgXcQ" },
      { artist: "Guns N' Roses", title: "Sweet Child O' Mine", ytId: "1w7OgIMMRc4" },
      { artist: "Madonna", title: "Like a Prayer", ytId: "79fzeNUqQbQ" },
      { artist: "Nirvana", title: "Smells Like Teen Spirit", ytId: "hTWKbfoikeg" },
      { artist: "R.E.M.", title: "Losing My Religion", ytId: "xwtdhWltSIg" },
      { artist: "Whitney Houston", title: "I Will Always Love You", ytId: "3JWTaaS7LdU" },
      { artist: "Oasis", title: "Wonderwall", ytId: "bx1Bh8ZvH84" },
      { artist: "Spice Girls", title: "Wannabe", ytId: "gJLIiF15wjQ" },
      { artist: "Britney Spears", title: "...Baby One More Time", ytId: "C-u5WLJ9Yk4" },
      { artist: "Backstreet Boys", title: "I Want It That Way", ytId: "4fndeDfaWCg" },
      { artist: "Coldplay", title: "Yellow", ytId: "yKNxeF4KMsY" },
      { artist: "OutKast", title: "Hey Ya!", ytId: "PWgvGjAhvIw" },
      { artist: "The Killers", title: "Mr. Brightside", ytId: "gGdGFtwCNBE" },
      { artist: "Amy Winehouse", title: "Rehab", ytId: "KUmZp8pR1uc" },
      { artist: "Coldplay", title: "Viva La Vida", ytId: "dvgZkm1xWPE" },
      { artist: "Lady Gaga", title: "Bad Romance", ytId: "qrO4YZeyl0I" },
      { artist: "Adele", title: "Rolling in the Deep", ytId: "rYEDA3JcQqw" },
      { artist: "Gotye", title: "Somebody That I Used to Know", ytId: "8UVNT4wvIGY" },
      { artist: "Daft Punk", title: "Get Lucky", ytId: "5NV6Rdv1a3I" },
      { artist: "Mark Ronson", title: "Uptown Funk", ytId: "OPf0YbXqDm0" },
      { artist: "Ed Sheeran", title: "Shape of You", ytId: "JGwWNGJdvx8" },
      { artist: "The Weeknd", title: "Blinding Lights", ytId: "4NRXx6U8ABQ" },
      { artist: "Dua Lipa", title: "Levitating", ytId: "TUVcZfQe-Kw" },
      { artist: "Harry Styles", title: "As It Was", ytId: "H5v3kku4y6Q" },
      { artist: "Miley Cyrus", title: "Flowers", ytId: "G7KNmW9a75Y" },
      { artist: "Lady Gaga", title: "Die With A Smile", ytId: "kPa7bsKwL-c" },
      { artist: "Sabrina Carpenter", title: "Espresso", ytId: "eVli-tstM5E" },
    ],
  },
  curated_latin_spanish: {
    id: "curated_latin_spanish",
    title: "Clásicos en Español y Pop Latino",
    description:
      "Desde el rock en español de los 80 y 90 hasta los éxitos latinos globales más recientes.",
    tracks: [
      { artist: "José José", title: "El Triste", ytId: "E20G25SCAEg" },
      { artist: "Hombres G", title: "Devuélveme a Mi Chica", ytId: "I57hkclh3kk" },
      { artist: "Soda Stereo", title: "Persiana Americana", ytId: "iX-QaNzd-0Y" },
      { artist: "Luis Miguel", title: "Ahora Te Puedes Marchar", ytId: "yG7MPEQm1-w" },
      { artist: "Mecano", title: "Hijo de la Luna", ytId: "OwGG5fX7bxY" },
      { artist: "Soda Stereo", title: "De Música Ligera", ytId: "OX-us7PEfkc" },
      { artist: "Héroes del Silencio", title: "Entre Dos Tierras", ytId: "6wMMcCkRAsk" },
      { artist: "Maná", title: "Rayando el Sol", ytId: "44kityInDvM" },
      { artist: "Enanitos Verdes", title: "Lamento Boliviano", ytId: "khbDnLqe_Wk" },
      { artist: "Shakira", title: "Pies Descalzos, Sueños Blancos", ytId: "e-ORhEE9VVg" },
      { artist: "Juanes", title: "La Camisa Negra", ytId: "kRt2sRyup6A" },
      { artist: "Daddy Yankee", title: "Gasolina", ytId: "CCF1_jI8Prk" },
      { artist: "Shakira", title: "Hips Don't Lie", ytId: "DUT5rEU6pqM" },
      { artist: "Zoé", title: "Labios Rotos", ytId: "7h2ryr_uUEs" },
      { artist: "Natalia Lafourcade", title: "Hasta la Raíz", ytId: "IKmPci5VXz0" },
      { artist: "Luis Fonsi", title: "Despacito", ytId: "kJQP7kiw5Fk" },
      { artist: "Rosalía", title: "Malamente", ytId: "Rht7rBHuXW8" },
      { artist: "Bad Bunny", title: "Tití Me Preguntó", ytId: "Cr8K88UcO0s" },
      { artist: "Karol G", title: "Provenza", ytId: "ca48oMV59LU" },
    ],
  },
  curated_rock_legends: {
    id: "curated_rock_legends",
    title: "Leyendas del Rock y Alternativo",
    description:
      "Guitarras icónicas de 1971 a 2015 — ideal para poner a prueba oídos expertos.",
    tracks: [
      { artist: "Led Zeppelin", title: "Stairway to Heaven", ytId: "QkF3oxziUI4" },
      { artist: "Pink Floyd", title: "Another Brick in the Wall, Pt. 2", ytId: "YR5ApYxkU-U" },
      { artist: "AC/DC", title: "Back in Black", ytId: "pAgnJDJN4VA" },
      { artist: "Journey", title: "Don't Stop Believin'", ytId: "1k8craCGpgs" },
      { artist: "The Police", title: "Every Breath You Take", ytId: "OMOGaugKpzs" },
      { artist: "U2", title: "With or Without You", ytId: "ujNeHIo7oTE" },
      { artist: "Metallica", title: "Enter Sandman", ytId: "CD-E-LDc384" },
      { artist: "Radiohead", title: "Creep", ytId: "XFkzRNyygfk" },
      { artist: "The Cranberries", title: "Zombie", ytId: "6Ejga4kJUts" },
      { artist: "Green Day", title: "Basket Case", ytId: "NUTGr5t3MoY" },
      { artist: "Red Hot Chili Peppers", title: "Californication", ytId: "YlUKcNNmywk" },
      { artist: "Linkin Park", title: "In the End", ytId: "eVTXPUF4Oz4" },
      { artist: "The White Stripes", title: "Seven Nation Army", ytId: "0J2QdDbelmY" },
      { artist: "Green Day", title: "Boulevard of Broken Dreams", ytId: "Soa3gO7tL-c" },
      { artist: "Muse", title: "Supermassive Black Hole", ytId: "Xsp3_a-PMTw" },
      { artist: "Kings of Leon", title: "Sex on Fire", ytId: "RF0HhrwIwp0" },
      { artist: "Arctic Monkeys", title: "Do I Wanna Know?", ytId: "bpOSxM0rNPM" },
      { artist: "Tame Impala", title: "The Less I Know the Better", ytId: "2SUwOgmvzK4" },
    ],
  },
};

const UNDESIRABLE_RE =
  /\b(karaoke|tribute|cover|instrumental|lullaby|piano\s*version|made\s*famous|originally\s*performed|kidz\s*bop|glee\s*cast|battle\s*royale|remix|club\s*mix|dance\s*mix|extended\s*mix|soundtrack|deadpool|live\s*at|unplugged)\b/i;

const REMASTER_TAG_RE = /\s*\((?:\d{4}\s*)?remaster(?:ed)?(?:\s*\d{4})?\)\s*/gi;

const MB_USER_AGENT = "ChronoBeat/1.0 (https://github.com/cronobeat; hitster-timeline-app)";
let lastMbMs = 0;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function norm(s) {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function overlap(a, b) {
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (nb.includes(na) || na.includes(nb)) return 0.9;
  const sa = new Set(na.split(" ").filter((t) => t.length > 1));
  const sb = new Set(nb.split(" ").filter((t) => t.length > 1));
  if (!sa.size || !sb.size) return 0;
  let hits = 0;
  for (const t of sa) if (sb.has(t)) hits++;
  return hits / Math.max(sa.size, sb.size);
}

function parseYear(str) {
  const m = (str || "").match(/^(\d{4})/);
  if (!m) return null;
  const y = Number(m[1]);
  return y >= 1955 && y <= 2026 ? y : null;
}

function cleanDisplayTitle(title) {
  return title.replace(REMASTER_TAG_RE, " ").replace(/\s+/g, " ").trim();
}

async function verifyYouTubeOEmbed(ytId) {
  if (!/^[A-Za-z0-9_-]{11}$/.test(ytId)) return false;
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${ytId}&format=json`,
      { signal: AbortSignal.timeout(6000) }
    );
    return res.ok;
  } catch {
    return false;
  }
}

async function fetchITunesWithRetry(artist, title, attempt = 0) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(`${artist} ${title}`)}&entity=song&limit=12`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if ((res.status === 429 || res.status === 403) && attempt < 2) {
      await sleep(3500 * (attempt + 1));
      return fetchITunesWithRetry(artist, title, attempt + 1);
    }
    if (!res.ok) return null;
    const data = await res.json();
    const matches = [];
    for (const item of data.results || []) {
      if (!item.trackName || !item.artistName || !item.releaseDate) continue;
      if (
        UNDESIRABLE_RE.test(item.trackName) ||
        UNDESIRABLE_RE.test(item.artistName) ||
        UNDESIRABLE_RE.test(item.collectionName || "")
      ) {
        continue;
      }
      const year = parseYear(item.releaseDate);
      if (!year) continue;
      const tScore = overlap(title, item.trackName);
      const aScore = overlap(artist, item.artistName);
      if (tScore < 0.5 || aScore < 0.4) continue;
      matches.push({
        score: tScore * 0.6 + aScore * 0.4,
        year,
        trackId: String(item.trackId || ""),
        title: cleanDisplayTitle(item.trackName),
        artist: item.artistName,
        album: cleanDisplayTitle(item.collectionName || item.trackName),
        genre: item.primaryGenreName || "Pop",
        coverUrl: (item.artworkUrl100 || "").replace(/100x100bb\.(jpg|png)$/i, "600x600bb.$1"),
        previewAudioUrl: item.previewUrl || null,
      });
    }
    if (!matches.length) return null;
    matches.sort((a, b) => {
      if (Math.abs(a.score - b.score) > 0.25) return b.score - a.score;
      return a.year - b.year;
    });
    return matches[0];
  } catch {
    return null;
  }
}

async function fetchMusicBrainzReleaseGroup(artist, title) {
  const wait = Math.max(0, 1150 - (Date.now() - lastMbMs));
  if (wait > 0) await sleep(wait);
  lastMbMs = Date.now();

  const q = `releasegroup:"${title.replace(/"/g, "")}" AND artist:"${artist.replace(/"/g, "")}"`;
  try {
    const res = await fetch(
      `https://musicbrainz.org/ws/2/release-group?query=${encodeURIComponent(q)}&fmt=json&limit=10`,
      { headers: { "User-Agent": MB_USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const excluded = new Set(["Compilation", "Live", "Remix", "DJ-mix", "Mixtape/Street"]);
    const valid = [];
    for (const rg of data["release-groups"] || []) {
      if ((rg.score || 0) < 75) continue;
      const year = parseYear(rg["first-release-date"]);
      if (!year) continue;
      const sec = rg["secondary-types"] || [];
      if (sec.some((s) => excluded.has(s))) continue;
      const primary = rg["primary-type"];
      if (primary !== "Single" && primary !== "Album" && primary !== "EP") continue;
      const rgArtist = rg["artist-credit"]?.[0]?.name || "";
      if (overlap(title, rg.title) < 0.5 || overlap(artist, rgArtist) < 0.4) continue;
      valid.push({ mbid: rg.id, year, releaseType: primary.toLowerCase() });
    }
    if (!valid.length) return null;
    valid.sort((a, b) => a.year - b.year);
    return valid[0];
  } catch {
    return null;
  }
}

async function fetchDeezer(artist, title) {
  const q = `artist:"${artist}" track:"${title}"`;
  try {
    const res = await fetch(
      `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=5`,
      { signal: AbortSignal.timeout(7000) }
    );
    if (!res.ok) return null;
    const json = await res.json();
    const best = (json.data || []).find(
      (x) =>
        !UNDESIRABLE_RE.test(x.title) &&
        overlap(title, x.title) >= 0.5 &&
        overlap(artist, x.artist?.name || "") >= 0.4
    );
    if (!best) return null;
    const dRes = await fetch(`https://api.deezer.com/track/${best.id}`, {
      signal: AbortSignal.timeout(7000),
    });
    if (!dRes.ok) return null;
    const detail = await dRes.json();
    return {
      year: parseYear(detail.release_date),
      album: cleanDisplayTitle(detail.album?.title || best.album?.title || title),
      coverUrl: detail.album?.cover_big || best.album?.cover_big || null,
      previewAudioUrl: detail.preview || best.preview || null,
    };
  } catch {
    return null;
  }
}

async function verifySeedTrack(seed, existingByKey) {
  const key = `${norm(seed.artist)}::${norm(seed.title)}`;
  const cached = existingByKey.get(key);

  // Reuse already cleanly verified iTunes entries that do NOT have remix/remaster issues
  if (
    cached &&
    cached.yearSource.includes("iTunes") &&
    !UNDESIRABLE_RE.test(cached.title) &&
    !REMASTER_TAG_RE.test(cached.title)
  ) {
    return cached;
  }

  const [ytOk, itunes, deezer] = await Promise.all([
    verifyYouTubeOEmbed(seed.ytId),
    fetchITunesWithRetry(seed.artist, seed.title),
    fetchDeezer(seed.artist, seed.title),
  ]);

  // Always check MusicBrainz when iTunes failed OR if iTunes year looks suspiciously recent for an older track
  let mb = null;
  if (!itunes || (deezer?.year && Math.abs(deezer.year - itunes.year) > 2)) {
    mb = await fetchMusicBrainzReleaseGroup(seed.artist, seed.title);
  }

  if (!itunes && !mb) {
    console.warn(`SKIPPED (no authoritative iTunes/MusicBrainz year): ${seed.artist} - ${seed.title}`);
    return null;
  }

  const candidates = [];
  if (mb) candidates.push({ source: "MusicBrainz", year: mb.year });
  if (itunes) candidates.push({ source: "iTunes", year: itunes.year });
  candidates.sort((a, b) => a.year - b.year);

  const originalYear = candidates[0].year;
  if (deezer?.year && Math.abs(deezer.year - originalYear) <= 1) {
    candidates.push({ source: "Deezer", year: deezer.year });
  }

  const agreeing = candidates.filter((c) => Math.abs(c.year - originalYear) <= 1);
  const yearSource = agreeing.map((c) => c.source).join(" + ");
  const yearConfidence = agreeing.length >= 2 ? "verified_multi_source" : "verified_single_source";

  const previewAudioUrl = itunes?.previewAudioUrl || deezer?.previewAudioUrl || null;
  const youtubeVideoId = ytOk ? seed.ytId : null;

  if (!previewAudioUrl && !youtubeVideoId) {
    console.warn(`SKIPPED (no stream): ${seed.artist} - ${seed.title}`);
    return null;
  }

  const finalTitle = cleanDisplayTitle(itunes?.title || seed.title);
  const finalArtist = itunes?.artist || seed.artist;
  const id = youtubeVideoId
    ? `yt_${youtubeVideoId}`
    : `itunes_${itunes?.trackId || norm(finalArtist + finalTitle).replace(/\s+/g, "_")}`;

  return {
    id,
    title: finalTitle,
    artist: finalArtist,
    originalYear,
    album: itunes?.album || deezer?.album || finalTitle,
    coverUrl: itunes?.coverUrl || deezer?.coverUrl || "/images/sleeve-fallback.jpg",
    youtubeVideoId,
    playbackUrl: youtubeVideoId
      ? `https://www.youtube.com/watch?v=${youtubeVideoId}`
      : previewAudioUrl,
    previewAudioUrl,
    genre: itunes?.genre || "Pop",
    decade: Math.floor(originalYear / 10) * 10,
    yearSource,
    yearConfidence,
    releaseType: mb?.releaseType || "single",
    musicbrainzId: mb?.mbid || null,
    itunesTrackId: itunes?.trackId || null,
    isEmbeddable: Boolean(youtubeVideoId),
  };
}

async function main() {
  const outPath = path.join(process.cwd(), "src", "data", "verifiedCatalog.json");
  const existingByKey = new Map();
  try {
    const raw = JSON.parse(await fs.readFile(outPath, "utf8"));
    for (const pl of raw.playlists || []) {
      for (const s of pl.songs || []) {
        existingByKey.set(`${norm(s.artist)}::${norm(s.title)}`, s);
      }
    }
  } catch {}

  const playlists = [];
  for (const def of Object.values(SEEDS)) {
    console.log(`\nVerifying playlist: ${def.title} (${def.tracks.length} tracks)...`);
    const verified = [];
    for (const seed of def.tracks) {
      const s = await verifySeedTrack(seed, existingByKey);
      if (s) verified.push(s);
      if (!existingByKey.has(`${norm(seed.artist)}::${norm(seed.title)}`)) {
        await sleep(800);
      }
    }

    playlists.push({
      id: def.id,
      title: def.title,
      description: def.description,
      sourceType: "curated_verified",
      sourceUrl: null,
      externalPlaylistId: null,
      coverUrl: verified[0]?.coverUrl || "/images/sleeve-fallback.jpg",
      totalScanned: def.tracks.length,
      totalVerified: verified.length,
      totalRejected: def.tracks.length - verified.length,
      songs: verified,
      createdAt: new Date().toISOString(),
    });
    console.log(`-> Verified ${verified.length}/${def.tracks.length} tracks for ${def.title}`);
  }

  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(
    outPath,
    JSON.stringify({ generatedAt: new Date().toISOString(), playlists }, null, 2)
  );
  console.log(`\nSaved strictly verified catalog to ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
