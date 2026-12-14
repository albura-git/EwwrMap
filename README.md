# EWWR – Mappa interattiva delle azioni

Pagina web statica (HTML + JavaScript, nessun server né database) che mostra su una mappa del mondo le azioni
registrate per la Settimana Europea per la Riduzione dei Rifiuti.
Versione online: <https://albura-git.github.io/EwwrMap>

## Cosa fa

- **Mappa** con zoom (rotella, pulsanti, doppio clic) e due mappe di base selezionabili (Light, Streets).
- **Cluster**: i punti vicini sono raggruppati (cerchi bianchi con anello scuro e numero: sono neutri apposta, così non
  si scambiano per colori della legenda; la grandezza indica la quantità). Un interruttore in *Map settings* disattiva i cluster: ogni azione diventa un punto e quelle che condividono le
  stesse coordinate si aprono a «girasole» attorno al punto, così se ne vede il colore.
- **Pannello a sinistra**, aperto all'avvio e chiudibile (su mobile parte chiuso), con ricerca (titolo, città, indirizzo)
  e filtri per tipo di entità, tema (R), **Waste streams** (compare solo se nei dati), data, paese e regione.
  I conteggi si aggiornano a ogni scelta. «Reset filters» compare in cima, fisso, solo quando c'è un filtro attivo.
- **Pannello «Map settings»** in basso a destra, sopra l'attribuzione, **fermo**: chiuso è solo il titolo; aperto contiene la
  scelta della colorazione, l'interruttore dei cluster e la mappa di base (Light / Streets, sulla stessa riga). Quando è
  scelta una colorazione, la sua **legenda** compare in un riquadro separato, più chiaro e stretto, sopra il pannello
  (solo mentre il pannello è aperto; scorre da sola se è lunga).
- **Colorazione dei punti**: all'avvio **colore unico** (verde). Si può cambiare in: tipo di entità, tema/R, **waste streams**
  (solo se nei dati), durata. **Regola unica**: un punto prende il colore di un valore solo se l'azione ne ha esattamente
  uno. Con **più valori** (più temi, più waste streams, giorni non consecutivi) il punto è **bianco con anello scuro**
  («Several options»); senza valore è grigio chiaro. Il colore di un punto non cambia con i filtri: i filtri decidono quali
  punti si vedono. Con un filtro attivo restano quindi i colori delle voci scelte più il bianco. I numeri in legenda sono
  **gli stessi dei filtri** (azioni che contengono quel valore), quindi possono sommare più dei punti in mappa; le righe
  «Several options» e «Not specified» non hanno numero. Durata: 1 giorno, 2–3, 4–6, 7+ (giorni consecutivi).
- **Popup** al clic con tipo di ente, titolo, temi, waste streams, luogo, date e link `target="_blank"` alla scheda
  su ewwr.eu. Se più azioni condividono lo stesso punto si apre un elenco, da cui si passa al dettaglio e si torna indietro.
- **Header**: titolo, «You are viewing N actions» (oppure «N of TOT actions» con i filtri) e pulsante *Share this view*,
  che copia un link con filtri, colorazione e posizione della mappa (utile per post social su un tema).
  Sotto gli 800 px sparisce «You are viewing»; sotto i 560 px il pulsante diventa solo icona. Funziona fino a ~340 px.
- **Su telefono** (fino a 760 px) i filtri si aprono sopra la mappa con uno sfondo semitrasparente sfocato, così i punti
  che cambiano si intravedono; in fondo c'è il pulsante «Show N actions» che chiude il pannello, e sul pulsante *Filters*
  compare quanti filtri sono attivi («Filters · 3»). Anche il pannello *Map settings* ha lo sfondo sfocato.
- **Zoom sui risultati**: con filtri attivi compare un pulsante sotto + e −; inquadra tutte le azioni filtrate tenendo
  conto dei controlli sovrapposti alla mappa (pulsante Filters, zoom, pannello Map settings se aperto).
- Grafica allineata a ewwr.eu (font Outfit, palette oliva / verde / ardesia). Interfaccia in inglese.

## Come si aggiornano i dati

1. Da WordPress esporta le azioni in Excel con **queste colonne e solo queste** (nessuna email o nome di contatto):

   | Colonna | Obbligatoria | Note |
   |---|---|---|
   | `Title`, `Entity types`, `Action themes`, `Countries and Regions`, `City`, `Street`, `Number`, `Action dates`, `Permalink`, `id` | sì | valori multipli separati da `\|`; date `gg/mm/aa`; paese e regione come «Italy - Piemonte» |
   | `Waste streams` (oppure `Impact Areas`, come si chiama ora nell'export del sito) | no | più valori separati da `\|`; se la colonna non c'è, il filtro semplicemente non compare |

   I nomi delle intestazioni non distinguono maiuscole/minuscole. Se manca una colonna obbligatoria, l'automazione
   si ferma con un messaggio che elenca le colonne trovate.
2. Su GitHub apri `data/source/`, *Add file → Upload files* e carica il nuovo export **chiamandolo `actions.xlsx`**
   (sostituisce quello esistente). Fai il commit.
3. Parte da sola l'automazione *Aggiorna i dati della mappa* (scheda **Actions**). Se non parte, aprila e premi *Run workflow*.
   Pulisce i dati, trova le coordinate dei soli indirizzi nuovi o modificati, scrive `data/data.json` e GitHub Pages
   pubblica la mappa aggiornata (1-2 minuti dopo la fine).

**Nome della colonna**: nell'export del sito si chiama `Impact Areas` (nome della tassonomia) e probabilmente resterà così;
lo script la accetta già. Nella mappa il filtro si chiama «Waste streams»: se in futuro si preferisce «Impact areas»,
va cambiato in `index.html` (titolo del filtro), nel popup (`detailEl()`) e in `MODES`/`FACET_LABEL` di `assets/app.js`.

Per aggiungere **un altro dato** all'export (come è stato fatto con Waste streams): una voce in `OPTIONAL_COLUMNS` e la
lettura in `normalise()` di `scripts/build_data.py`, e un filtro in `assets/app.js` (vedi *Personalizzare*).

### Come vengono trovate le coordinate e a cosa serve la cache
Le latitudini/longitudini eventualmente presenti nell'Excel **non vengono usate**: tutto parte da paese, regione,
città, via e numero civico, tramite Nominatim (OpenStreetMap), che consente **una richiesta al secondo**. Lo script
lavora su GitHub (non sul tuo computer, non nel browser dei visitatori) in due passaggi: prima il centro di ogni città,
poi ogni indirizzo (con il numero civico; se non lo trova, riprova con la sola via).

| Livello (`pr` nel JSON) | Significato | Nel popup |
|---|---|---|
| `address` | indirizzo trovato | nessuna nota |
| `street` | trovata la via ma non il civico | «Approximate location (street level)» |
| `city` | centro della città/comune | «Approximate location: …centre of the city» |
| `region` / `country` | centro della regione / del paese (solo se la città non si trova) | nota analoga |

Un indirizzo viene accettato solo se cade **entro 50 km dal centro della sua città** (parametro `--max-km`): è un
controllo di sicurezza contro le vie omonime in altre città, non uno standard. Se è più lontano si resta sul centro città.

La **cache** (`data/geocode-cache.json`) ricorda ogni ricerca già fatta. La chiave è il *testo* del luogo
(paese, città, via, numero), non l'`id` dell'azione: un indirizzo scritto uguale a prima non viene ricercato, uno
modificato sul sito sì. Anche i luoghi non trovati vengono ricordati; gli errori di rete invece no, e si ritentano
alla volta dopo. Il **primo giro** completo richiede alcune ore; poi bastano pochi minuti. Se il lavoro supera il tempo
massimo (330 minuti) salva tutto e si ferma: basta rilanciarlo. **Non cancellare la cache.**
Le azioni senza posizione sono elencate in `data/not-on-map.csv`: correggendo l'indirizzo sul sito e riesportando,
compaiono alla prossima esecuzione.

Alternativa all'automazione, in locale: `pip install openpyxl`, poi `python scripts/build_data.py`
(opzioni: `--passes city`, `--max-minutes N`, `--max-km N`, `--no-network` per usare solo la cache).

## Pubblicare su GitHub Pages

1. Repository **pubblico** con tutto il contenuto di questa cartella. La cartella nascosta `.github` non si trascina:
   crea `.github/workflows/update-map-data.yml` con *Add file → Create new file* e incolla il contenuto del file.
2. *Settings → Pages → Build and deployment → Deploy from a branch → `main` / `/ (root)`*.
3. *Settings → Actions → General → Workflow permissions → Read and write permissions* (serve per salvare `data.json`).
4. (Facoltativo) *Settings → Secrets and variables → Actions → Variables*: `NOMINATIM_EMAIL` con un indirizzo di contatto.

Dopo ogni modifica ai file, se vedi ancora la versione vecchia ricarica forzando (Cmd+Shift+R). I collegamenti a
`app.js` e `style.css` in `index.html` hanno un numero di versione (`?v=…`): cambialo quando li modifichi.

### Inserirla nel sito WordPress
Blocco «HTML personalizzato»:

```html
<iframe src="https://albura-git.github.io/EwwrMap/?embed=1"
        style="width:100%;height:80vh;min-height:560px;border:0" loading="lazy"
        title="EWWR actions map"></iframe>
```
`?embed=1` nasconde il titolo e lascia solo la barra con il conteggio e il pulsante di condivisione. Si possono
aggiungere filtri già impostati, per esempio `?embed=1#th=Reuse&cb=theme`.
Parametri dell'indirizzo: `q` ricerca, `e` entità, `th` temi, `ws` waste streams, `co` paesi, `rg` regioni,
`d` giorni, `cb` colorazione (`entity|theme|ws|duration`; senza `cb` = colore unico), `cl=0` senza cluster, `v` posizione.

## Provarla in locale
Aprendo `index.html` con doppio clic il browser blocca la lettura di `data/data.json`. Basta un mini-server:
`python3 -m http.server 8000` nella cartella e poi <http://localhost:8000>.

## Personalizzare (`assets/app.js`)
- **Modi di colorazione**: `MODES` (etichetta) + `buildColorInfo()` (regole e colori).
- **Palette**: `CFG.palette`, `CFG.themeColors` (un colore per ogni R), `CFG.wasteColors` (un colore per ogni waste stream; quelli non elencati prendono un colore dalla palette), `CFG.rampDuration`; ordine dei temi: `CFG.themeOrder`; colore dei punti con più valori: `CFG.multiColor` e `CFG.multiRing`.
- **Nuovo filtro a spunta**: aggiungi l'id a `FILTER_IDS`, un `<section>` in `index.html` (come `facet-ws`) e una riga
  in `buildSidebar()`, `match()` e (se vuoi mostrarlo) nel popup `detailEl()`.
- **Colori e font della pagina**: variabili all'inizio di `assets/style.css`.

## Robustezza (cosa succede se…)
- il file dati manca o è corrotto, o non contiene azioni: la mappa mostra un messaggio chiaro invece di restare in «Loading»;
- una riga ha coordinate non valide o campi vuoti: viene ignorata o completata con un valore neutro, senza fermare la mappa;
- l'export ha id doppi: lo script tiene la prima riga e lo segnala nel log;
- lo script si interrompe mentre scrive: `data.json` si scrive in modo atomico, quindi resta quello di prima;
- l'Excel non ha la colonna `Waste streams`: tutto funziona, senza quel filtro.

## Mappe di base e crediti
Mappa «Light»: Esri World Light Gray; «Streets»: OpenStreetMap (selettore in alto a destra); entrambe senza chiave API,
con attribuzione. Per un uso molto intenso conviene un provider con chiave (MapTiler, Stadia): si aggiunge in `CFG.basemaps`.
Librerie in `vendor/`: Leaflet 1.9.4 (BSD-2), Leaflet.markercluster 1.5.3 (MIT), font Outfit (SIL OFL).
Dati geografici: © contributori di OpenStreetMap (ODbL), tramite Nominatim.

## Contenuto del repository
```
index.html                 pagina
assets/app.js, style.css   logica e grafica
vendor/                    librerie e font (nessuna dipendenza esterna a parte le mappe)
data/source/actions.xlsx   l'export da aggiornare
data/data.json             dati pubblici usati dalla mappa (generato)
data/geocode-cache.json    coordinate già trovate (generato, da tenere)
data/not-on-map.csv        azioni senza posizione (generato)
scripts/build_data.py      da Excel a data.json
.github/workflows/         automazione GitHub Actions
```
