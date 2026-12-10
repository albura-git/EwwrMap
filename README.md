# EWWR – Mappa interattiva delle azioni

Pagina web statica (HTML + JavaScript, nessun server) che mostra su una mappa del mondo le azioni registrate per la
Settimana Europea per la Riduzione dei Rifiuti, con:

- punti **raggruppati in cluster** (zoom con rotella, pulsanti o doppio clic);
- pannello a sinistra **chiudibile** con ricerca e filtri per tipo di entità, tema, data, paese e regione (con conteggi aggiornati);
- **colorazione dinamica** dei punti (tipo di entità, primo giorno, durata, paese) scelta dall'utente in *Map settings*, che resta attiva dopo i filtri;
- **popup** con i dettagli dell'azione e link (`target="_blank"`) alla scheda sul sito;
- **viste condivisibili**: filtri, colorazione e posizione della mappa sono nell'indirizzo della pagina (pulsante *Copy link to this view*);
- grafica allineata a ewwr.eu (font Outfit, palette oliva / verde / ardesia, filtri quadrati con spunta verde);
- interfaccia in inglese.

## Come si aggiornano i dati

1. Da WordPress esporta le azioni in Excel con **queste 10 colonne e solo queste** (nessuna email o nome di contatto):
   `Title, Entity types, Action themes, Countries and Regions, City, Street, Number, Action dates, Permalink, id`.
   Temi e date sono separati da `|`, le date sono `gg/mm/aa` (come nell'export attuale).
2. Su GitHub, nel repository, apri `data/source/` e carica il file **sostituendo** `actions.xlsx`
   (*Add file → Upload files*, con lo stesso nome; oppure rinomina il nuovo export in `actions.xlsx`).
3. Parte da sola l'automazione *Aggiorna i dati della mappa* (scheda **Actions**): pulisce i dati, trova le coordinate
   dei soli indirizzi nuovi e aggiorna `data/data.json`. A fine lavoro GitHub Pages pubblica la mappa aggiornata.

Il **primo giro** (quando la cache delle coordinate è vuota o incompleta) richiede alcune ore, perché il servizio
gratuito di geocoding (Nominatim / OpenStreetMap) consente una richiesta al secondo. Se il lavoro si interrompe
(limite di 6 ore di GitHub) basta rilanciarlo: riparte da dove era arrivato. Dai giri successivi servono pochi minuti.

### Come vengono trovate le coordinate
Le latitudini/longitudini eventualmente presenti nell'Excel **non vengono usate**: tutto parte da paese, regione,
città, via e numero civico. Per ogni azione si cerca:

| Livello (`pr` nel JSON) | Significato | Nel popup |
|---|---|---|
| `address` | indirizzo trovato (via + civico o luogo) | nessuna nota |
| `street` | trovata la via ma non il civico | «Approximate location (street level)» |
| `city` | centro della città/comune | «Approximate location: centre of the city» |
| `region` / `country` | centro della regione / del paese (solo se la città non si trova) | nota analoga |

Un indirizzo viene accettato solo se cade **entro 30 km dal centro della sua città** (evita le vie omonime in altri
paesi). Le azioni non localizzabili sono elencate in `data/not-on-map.csv`: correggendo l'indirizzo sul sito ed
esportando di nuovo, compaiono alla prossima esecuzione.

Alternativa all'automazione: in locale `pip install openpyxl` e poi `python scripts/build_data.py`
(opzioni: `--passes city` per fare solo le città, che è molto più veloce; `--max-minutes N`).

## Pubblicare su GitHub Pages (mappa pubblica)

1. Crea un repository **pubblico** e carica tutto il contenuto di questa cartella
   (se la cartella nascosta `.github` non viene caricata col trascinamento, crea il file
   `.github/workflows/update-map-data.yml` da *Add file → Create new file* copiandone il contenuto).
2. *Settings → Pages → Build and deployment → Deploy from a branch → `main` / `/ (root)`*.
3. Dopo un minuto la mappa è su `https://<utente>.github.io/<repository>/`.
4. *Settings → Actions → General → Workflow permissions → Read and write permissions* (serve all'automazione per salvare `data.json`).
5. (Facoltativo, consigliato) *Settings → Secrets and variables → Actions → Variables*: aggiungi `NOMINATIM_EMAIL` con
   un indirizzo di contatto dell'associazione, come richiede la policy d'uso di Nominatim.

### Inserirla nel sito WordPress
Blocco «HTML personalizzato» (o shortcode HTML di WPBakery):

```html
<iframe src="https://<utente>.github.io/<repository>/?embed=1"
        style="width:100%;height:80vh;min-height:560px;border:0" loading="lazy"
        title="EWWR actions map"></iframe>
```
`?embed=1` nasconde la fascia del titolo. Si possono aggiungere filtri già impostati, per esempio
`?embed=1#th=Reuse&cb=country`: ottimo per un post social «tutte le azioni su un tema».

## Provarla in locale
Aprendo `index.html` con doppio clic il browser blocca la lettura di `data/data.json`. Basta un mini-server:
`python3 -m http.server 8000` nella cartella e poi <http://localhost:8000>.

## Personalizzare (tutto in `assets/app.js`, blocco `CFG` e `MODES` in cima)
- **Modi di colorazione**: `MODES` (etichetta) + `buildColorInfo()` (regole e colori). Aggiungerne uno = aggiungere una voce.
- **Palette**: `CFG.palette`, `CFG.rampDates`, `CFG.rampDuration`.
- **Ordine dei temi** nel filtro: `CFG.themeOrder`.
- **Colori e font della pagina**: variabili all'inizio di `assets/style.css` (`--olive`, `--green`, `--slate`…).
- **Nuovo filtro**: i filtri a spunta sono generati da `buildSidebar()`; i dati arrivano da `scripts/build_data.py` (`normalise`).

## Mappe di base e crediti
Mappa «Light»: Esri World Light Gray; mappa «Streets»: OpenStreetMap (selettore in alto a destra). Entrambe sono
usate senza chiave, con la relativa attribuzione. I tile gratuiti di CARTO ora richiedono una chiave API; per un uso
molto intenso conviene un provider con chiave (MapTiler, Stadia): si aggiunge in `CFG.basemaps`.
Librerie incluse in `vendor/`: Leaflet 1.9.4 (BSD-2), Leaflet.markercluster 1.5.3 (MIT), font Outfit (SIL OFL).
Dati geografici: © contributori di OpenStreetMap (ODbL), tramite Nominatim.

## Contenuto del repository
```
index.html                 pagina
assets/app.js, style.css   logica e grafica
vendor/                    librerie e font (nessuna dipendenza esterna a parte le mappe)
data/source/actions.xlsx   l'export da aggiornare
data/data.json             dati pubblici usati dalla mappa (generato)
data/geocode-cache.json    coordinate già trovate (generato, tienilo)
data/not-on-map.csv        azioni senza posizione (generato)
scripts/build_data.py      da Excel a data.json
.github/workflows/         automazione GitHub Actions
```
