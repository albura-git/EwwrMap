#!/usr/bin/env python3
"""
Trasforma l'export Excel delle azioni EWWR in data/data.json (usato dalla mappa).

  python scripts/build_data.py                       # usa data/source/actions.xlsx
  python scripts/build_data.py --max-minutes 300     # si ferma dopo 300 min (la cache resta salvata)
  python scripts/build_data.py --passes city         # solo geocoding a livello città (veloce)

Passi di geocoding (tutti con cache in data/geocode-cache.json, quindi ogni
export successivo geocodifica solo gli indirizzi nuovi):
  1. city    -> centro della città/comune (serve come base e come controllo di coerenza)
  2. address -> indirizzo preciso (via + numero civico), accettato solo se cade
                entro 50 km dal centro della città (--max-km), altrimenti si resta sul centro città
  3. fallback regione / paese per le righe la cui città non viene trovata

Nel file pubblico finiscono SOLO le colonne in COLUMNS / OPTIONAL_COLUMNS qui sotto (nessun dato personale:
niente email, nomi dei referenti, telefoni).

Colonne opzionali (es. "Waste streams"): se mancano nell'Excel la mappa funziona lo stesso, senza quel filtro.
"""
import argparse, csv, datetime as dt, html, json, math, os, re, sys, threading, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "source", "actions.xlsx")
OUT = os.path.join(ROOT, "data", "data.json")
CACHE = os.path.join(ROOT, "data", "geocode-cache.json")
REPORT = os.path.join(ROOT, "data", "not-on-map.csv")

# Colonne lette dall'Excel (tutto il resto viene ignorato).
COLUMNS = {
    "title": "Title", "entity": "Entity types", "themes": "Action themes",
    "region": "Countries and Regions", "city": "City", "street": "Street",
    "number": "Number", "dates": "Action dates", "url": "Permalink", "id": "id",
}
# Colonne facoltative: nome (o nomi alternativi) dell'intestazione nell'Excel. Se non ci sono, la mappa funziona senza.
# Per aggiungere un nuovo dato: nuova voce qui + lettura in normalise() + (se serve) un filtro in assets/app.js.
# "waste": nell'export del sito la colonna si chiama ancora "Impact Areas" (nome della tassonomia), ma contiene i
# waste streams: per questo sono accettati entrambi i nomi. Nella mappa il filtro si chiama "Waste streams".
OPTIONAL_COLUMNS = {
    "waste": ("Waste streams", "Waste stream", "Impact Areas", "Impact Area"),
}

COUNTRY_CC = {
    "Italy": ["it"], "Spain": ["es"], "France": ["fr", "gf", "gp", "mq", "re", "yt", "nc", "pf", "pm", "wf", "bl", "mf", "tf"],
    "Portugal": ["pt"], "Germany": ["de"], "Hungary": ["hu"], "Greece": ["gr"], "Malta": ["mt"], "Monaco": ["mc"],
    "Turkey": ["tr"], "United Kingdom": ["gb"], "Estonia": ["ee"], "Slovenia": ["si"], "Belgium": ["be"],
    "Sweden": ["se"], "Austria": ["at"], "Andorra": ["ad"], "Lithuania": ["lt"], "Luxembourg": ["lu"],
    "Cyprus": ["cy"], "Slovakia": ["sk"], "Finland": ["fi"], "Ireland": ["ie"], "Bulgaria": ["bg"],
    "Poland": ["pl"], "Switzerland": ["ch"], "Romania": ["ro"], "Albania": ["al"], "Dominican republic": ["do"],
    "Latvia": ["lv"], "Netherlands": ["nl"], "Croatia": ["hr"], "Ukraine": ["ua"],
}
# Paesi per cui il nome della regione è utile come indizio nella ricerca della città.
REGION_HINT_COUNTRIES = {"Italy", "Spain"}
JUNK = {"", "_", "-", "--", "---", ".", "x", "none", "null", "n/a", "na", "?"}
UA = "EWWR-actions-map/1.0 (https://github.com/albura-git/EwwrMap; geocoding of public EWWR action addresses)"

# --------------------------------------------------------------------------- pulizia
def clean(v):
    if v is None: return ""
    s = html.unescape(str(v)).replace("\xa0", " ")
    s = re.sub(r"\s+", " ", s).strip().strip(",;").strip()
    return "" if s.lower() in JUNK else s

def smart_case(s):
    return s.title() if s and (s.isupper() or s.islower()) else s

def parse_region(s):
    s = clean(s)
    if " - " in s:
        c, r = s.split(" - ", 1)
        r = r.strip()
        return c.strip(), ("Other regions" if r.lower() == "other regions" else r)
    return s, ""

def clean_city(raw):
    c = clean(raw)
    hint = ""
    m = re.search(r"\(([^)]*)\)", c)
    if m:
        hint = m.group(1).strip()
        c = re.sub(r"\([^)]*\)", "", c).strip()
    c = re.sub(r"^(municipio de|ayuntamiento de|comune di|gemeinde|mairie de)\s+", "", c, flags=re.I)
    return smart_case(c.strip(" ,")), hint

NUM_OK = re.compile(r"^\d{1,5}\s?[A-Za-z]?([/\-]\s?\w{1,3})?$")
def clean_number(v):
    """-> (numero_per_geocoding, testo_per_visualizzazione)"""
    if isinstance(v, float) and v.is_integer(): v = int(v)
    s = clean(v)
    if not s or s.lower() in {"0", "s/n", "sn", "s.n.", "sem número", "sem numero"}: return "", ""
    if re.match(r"^\+?\d[\d\s().-]{7,}$", s): return "", ""        # telefono nel campo numero
    if NUM_OK.match(s): return s, s
    return "", s

def street_line(street, num_txt):
    """Via + numero ("Palm Street 53/1"); se il campo numero contiene testo libero (es. nome di una scuola) lo separa con una virgola."""
    if not num_txt: return street
    if not street: return num_txt
    return f"{street} {num_txt}" if NUM_OK.match(num_txt) else f"{street}, {num_txt}"

def parse_dates(s):
    out = []
    for d in clean(s).split("|"):
        m = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{2,4})$", d.strip())
        if m:
            dd, mm, yy = int(m[1]), int(m[2]), int(m[3])
            yy += 2000 if yy < 100 else 0
            try: out.append(dt.date(yy, mm, dd).isoformat())
            except ValueError: pass
    return sorted(set(out))

def head_key(h):
    """Chiave di confronto delle intestazioni: ignora maiuscole, spazi e punteggiatura ("Waste Streams" == "waste_streams")."""
    return re.sub(r"[^a-z0-9]", "", clean(h).lower())

def read_rows(path):
    """Legge l'Excel e restituisce una riga (dict) per azione. Si ferma con un messaggio chiaro se mancano colonne obbligatorie."""
    try:
        ws = openpyxl.load_workbook(path, read_only=True, data_only=True).active
    except Exception as e:
        sys.exit(f"Impossibile aprire l'Excel {path}: {e}")
    rows = ws.iter_rows(values_only=True)
    head = [clean(h) for h in next(rows, [])]
    pos = {head_key(h): i for i, h in reversed(list(enumerate(head))) if h}
    missing = [c for c in COLUMNS.values() if head_key(c) not in pos]
    if missing: sys.exit(f"Colonne mancanti nell'Excel: {missing}\nTrovate: {head}")
    idx = {k: pos[head_key(v)] for k, v in COLUMNS.items()}
    for k, names in OPTIONAL_COLUMNS.items():
        found = next((pos[head_key(n)] for n in names if head_key(n) in pos), None)
        print(f"Colonna facoltativa '{names[0]}' (o {', '.join(repr(n) for n in names[1:])}): " + ("trovata" if found is not None else "NON presente nell'Excel (il filtro corrispondente non comparirà)"))
        if found is not None: idx[k] = found
    for r in rows:
        if r is None or all(c in (None, "") for c in r): continue
        yield {k: (r[i] if i < len(r) else None) for k, i in idx.items()}

def split_terms(v):
    """Celle con più valori separati da "|" (come escono dal sito) -> lista pulita e senza doppioni, nell'ordine originale."""
    out = []
    for t in clean(v).split("|"):
        t = clean(t)
        if t and t not in out: out.append(t)
    return out

def normalise(raw):
    country, region = parse_region(raw["region"])
    city, city_hint = clean_city(raw["city"])
    street = smart_case(clean(raw["street"]))
    num_geo, num_txt = clean_number(raw["number"])
    themes = split_terms(raw["themes"])
    url = clean(raw["url"])
    rid = raw["id"]
    if isinstance(rid, float) and rid.is_integer(): rid = int(rid)
    a = {
        "i": int(rid) if str(rid).strip().isdigit() else clean(rid),
        "t": clean(raw["title"]),
        "e": clean(raw["entity"]),
        "th": themes,
        "co": country, "rg": region, "ci": city,
        "ad": ", ".join(p for p in [street_line(street, num_txt), city] if p),
        "d": parse_dates(raw["dates"]),
        "u": url,
    }
    waste = split_terms(raw.get("waste"))
    if waste: a["ws"] = waste                  # facoltativo: la chiave c'è solo se l'azione ha almeno un valore
    geo = {"country": country, "region": region, "city": city, "city_hint": city_hint,
           "street": street, "number": num_geo}
    return a, geo

# --------------------------------------------------------------------------- geocoding
ERR = object()   # errore di rete / limite di richieste: NON va messo in cache (verrà ritentato alla prossima esecuzione)

class Geocoder:
    def __init__(self, path, deadline):
        self.path, self.deadline = path, deadline
        self.cache = json.load(open(path, encoding="utf-8")) if os.path.exists(path) else {}
        self.last, self.dirty, self.calls, self.errors = 0.0, 0, 0, 0
        self.tlock, self.slock = threading.Lock(), threading.Lock()
        self.email = os.environ.get("NOMINATIM_EMAIL", "")

    def save(self):
        tmp = self.path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self.cache, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
        os.replace(tmp, self.path); self.dirty = 0

    def out_of_time(self):
        return self.deadline and time.time() > self.deadline

    def _search(self, q, cc):
        params = {"q": q, "format": "jsonv2", "limit": 1, "addressdetails": 0, "accept-language": "en"}
        if cc: params["countrycodes"] = ",".join(cc)
        if self.email: params["email"] = self.email
        url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(params)
        for attempt in range(5):
            with self.tlock:                       # al massimo 1 richiesta/secondo in totale (policy Nominatim)
                wait = 1.1 - (time.time() - self.last)
                if wait > 0: time.sleep(wait)
                self.last = time.time(); self.calls += 1
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=30) as r:
                    data = json.load(r)
                return data[0] if data else None
            except urllib.error.HTTPError as e:
                if e.code in (429, 502, 503, 504):
                    time.sleep(30 * (attempt + 1)); continue
                if e.code == 403: sys.exit("Nominatim ha rifiutato le richieste (403): riprova più tardi.")
                return ERR
            except Exception:
                time.sleep(5 * (attempt + 1))
        return ERR

    def lookup(self, key, q, cc, accept=None):
        if key in self.cache: return self.cache[key]
        if self.out_of_time(): return "TIMEOUT"
        res = self._search(q, cc)
        if res is ERR:
            self.errors += 1
            return None
        val = None
        if res and (accept is None or accept(res)):
            val = [round(float(res["lat"]), 5), round(float(res["lon"]), 5), res.get("category", ""), res.get("type", "")]
        with self.slock:
            self.cache[key] = val
            self.dirty += 1
            if self.dirty >= 40: self.save()
        return val

def hav(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))

ADMIN_TYPES = {"city", "town", "village", "hamlet", "suburb", "neighbourhood", "quarter", "municipality", "county",
               "state", "region", "island", "administrative", "city_block", "borough", "district", "locality",
               "isolated_dwelling", "farm", "province", "state_district", "country", "postcode"}

def is_precise(v):
    return bool(v) and not (v[2] == "boundary" or (v[2] == "place" and v[3] in ADMIN_TYPES))

def city_key(g):
    hint = g["region"] if g["country"] in REGION_HINT_COUNTRIES and g["region"] not in ("", "Other regions") else ""
    return f"c|{g['country'].lower()}|{hint.lower()}|{g['city'].lower()}|{g['city_hint'].lower()}", hint

def city_lookup(gc, g):
    key, hint = city_key(g)
    cc = COUNTRY_CC.get(g["country"])
    if not g["city"]: return None
    extra = [g["city_hint"]] if g["city_hint"] else []
    q = ", ".join(p for p in [g["city"], *extra, hint, g["country"] if not cc else ""] if p)
    if key not in gc.cache and key + "|nohint" in gc.cache:      # risultato già trovato senza indizio regione
        return gc.cache[key + "|nohint"]
    v = gc.lookup(key, q, cc)
    if v is None and hint and key in gc.cache and gc.cache[key] is None:   # riprova senza l'indizio regione
        k2 = key + "|nohint"
        v = gc.lookup(k2, ", ".join(p for p in [g["city"], *extra] if p), cc)
    return v

MAX_KM = 50   # distanza massima tra centro città e indirizzo trovato (può essere cambiata con --max-km)

def addr_key(g):
    return f"a|{g['country'].lower()}|{g['city'].lower()}|{g['street'].lower()}|{g['number'].lower()}"

def addr_lookup(gc, g, centre):
    if not g["street"] or not g["city"]: return None
    cc = COUNTRY_CC.get(g["country"])
    near = (lambda res: centre is None or hav(centre, (float(res["lat"]), float(res["lon"]))) <= MAX_KM)
    street_no = " ".join(p for p in [g["street"], g["number"]] if p)
    v = gc.lookup(addr_key(g), f"{street_no}, {g['city']}", cc, accept=near)
    if v == "TIMEOUT": return v
    if v is None and g["number"]:                      # riprova senza il numero civico -> precisione "via"
        k2 = addr_key(g) + "|nonum"
        v = gc.lookup(k2, f"{g['street']}, {g['city']}", cc, accept=near)
    return v

def fallback_lookup(gc, g, level):
    cc = COUNTRY_CC.get(g["country"])
    if level == "region" and g["region"] and g["region"] != "Other regions":
        return gc.lookup(f"r|{g['country'].lower()}|{g['region'].lower()}", f"{g['region']}, {g['country']}", cc)
    return gc.lookup(f"k|{g['country'].lower()}", g["country"], cc)

# --------------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", default=SRC)
    ap.add_argument("--passes", default="city,address")
    ap.add_argument("--max-minutes", type=float, default=0)
    ap.add_argument("--no-network", action="store_true", help="non geocodificare: usa solo la cache")
    ap.add_argument("--max-km", type=float, default=50, help="un indirizzo trovato a più km dal centro della città viene scartato (vie omonime altrove)")
    ap.add_argument("--workers", type=int, default=4, help="richieste in parallelo (il ritmo resta 1/s)")
    ap.add_argument("--cache", default=CACHE, help="file di cache del geocoding")
    ap.add_argument("--out", default=OUT, help="file JSON di output")
    a = ap.parse_args()
    passes = set(a.passes.split(","))
    deadline = time.time() + a.max_minutes * 60 if a.max_minutes else 0

    items, seen = [], set()
    for r in read_rows(a.source):
        act, g = normalise(r)
        if act["i"] != "" and act["i"] in seen:          # stesso id due volte nell'export: si tiene la prima
            print(f"  attenzione: id {act['i']} duplicato, riga ignorata"); continue
        seen.add(act["i"]); items.append((act, g))
    if not items: sys.exit("L'Excel non contiene azioni.")
    print(f"Righe lette: {len(items)}")
    global MAX_KM; MAX_KM = a.max_km
    gc = Geocoder(a.cache, deadline)
    if a.no_network: gc.deadline = 1  # già scaduto: solo cache

    # passo 1: città uniche
    cities, weight = {}, {}
    for _, g in items:
        k = city_key(g)[0]; cities.setdefault(k, g); weight[k] = weight.get(k, 0) + 1
    # le città con più azioni per prime: se il tempo finisce, la mappa è comunque il più completa possibile
    todo = [g for k, g in sorted(cities.items(), key=lambda kv: -weight[kv[0]]) if k not in gc.cache and g["city"]]
    print(f"Città uniche: {len(cities)} (da geocodificare: {len(todo)})")
    if "city" in passes:
        with ThreadPoolExecutor(a.workers) as ex:
            for n, r in enumerate(ex.map(lambda g: city_lookup(gc, g), todo), 1):
                if n % 100 == 0: print(f"  città {n}/{len(todo)}", flush=True)
        if gc.out_of_time(): print("Tempo massimo raggiunto (città)")
        gc.save()

    # passo 2: indirizzi
    if "address" in passes:
        addrs, aw = {}, {}
        for _, g in items:
            if g["street"]:
                k = addr_key(g); addrs.setdefault(k, g); aw[k] = aw.get(k, 0) + 1
        todo = [g for k, g in sorted(addrs.items(), key=lambda kv: -aw[kv[0]]) if k not in gc.cache]
        print(f"Indirizzi unici: {len(addrs)} (da geocodificare: {len(todo)})")
        def do_addr(g):
            c = city_lookup(gc, g)
            centre = tuple(c[:2]) if isinstance(c, list) else None
            return addr_lookup(gc, g, centre)
        with ThreadPoolExecutor(a.workers) as ex:
            for n, r in enumerate(ex.map(do_addr, todo), 1):
                if n % 100 == 0: print(f"  indirizzi {n}/{len(todo)}", flush=True)
        if gc.out_of_time(): print("Tempo massimo raggiunto (indirizzi)")
        gc.save()

    # assemblaggio
    out, missing, prec_count = [], [], {}
    for act, g in items:
        centre = city_lookup(gc, g) if g["city"] else None
        centre = centre if isinstance(centre, list) else None
        pt, prec = None, None
        if g["street"] and g["city"]:
            v = gc.cache.get(addr_key(g))
            if v is None: v = gc.cache.get(addr_key(g) + "|nonum"); nonum = True
            else: nonum = False
            if is_precise(v):
                pt = v[:2]
                prec = "street" if (nonum or v[3] in {"residential", "tertiary", "secondary", "primary", "unclassified", "service", "pedestrian", "footway", "living_street", "path", "trunk", "track", "cycleway"}) else "address"
        if pt is None and centre: pt, prec = centre[:2], "city"
        if pt is None:
            for level in ("region", "country"):
                v = fallback_lookup(gc, g, level)
                if isinstance(v, list): pt, prec = v[:2], level; break
        if pt is None:
            missing.append((act, g)); continue
        act["la"], act["lo"], act["pr"] = pt[0], pt[1], prec
        prec_count[prec] = prec_count.get(prec, 0) + 1
        out.append(act)
    gc.save()

    years = [int(d[:4]) for x in out for d in x["d"]]
    meta = {"generated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
            "edition": max(years) if years else None, "total_rows": len(items), "on_map": len(out),
            "precision": prec_count}
    n_ws = sum(1 for x in out if x.get("ws"))
    if n_ws: meta["with_waste_streams"] = n_ws
    pending = sum(1 for _, g in items if g["city"] and city_key(g)[0] not in gc.cache and city_key(g)[0] + "|nohint" not in gc.cache)
    if pending: meta["pending"] = pending      # coordinate non ancora calcolate (geocoding interrotto o ancora in corso)
    if not out: sys.exit("Nessuna azione con coordinate: il file dati esistente non viene toccato.")
    # scrittura "atomica": se lo script si interrompe a metà, data.json resta quello di prima (e la mappa continua a funzionare)
    tmp = a.out + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"meta": meta, "actions": out}, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, a.out)
    with open(os.path.join(os.path.dirname(os.path.abspath(a.out)), os.path.basename(REPORT)), "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, quoting=csv.QUOTE_ALL)
        w.writerow(["id", "title", "country_region", "city", "street", "number"])
        for act, g in missing:
            w.writerow([act["i"], act["t"], f"{g['country']} {g['region']}".strip(), g["city"], g["street"], g["number"]])
    print(json.dumps(meta, ensure_ascii=False))
    print(f"Non sulla mappa: {len(missing)} (vedi data/not-on-map.csv). Chiamate a Nominatim: {gc.calls}, errori di rete: {gc.errors}")
    if gc.errors: print("Ci sono stati errori di rete: le ricerche non riuscite verranno ritentate alla prossima esecuzione.")

if __name__ == "__main__":
    main()
