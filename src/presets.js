/* ==========================================================================
   Corpus Studio — Built-in Presets, Hardware Templates & Corpus Reference
   ========================================================================== */

const CorpusPresets = (() => {
  const STARTER_LIBRARY = [
    {
      id: "nozka-wieniec-joint",
      name: "Nóżka Dreko → Poket w wieńcu ([JOINT] J=1)",
      filename: "POKET_NOZKA_WIENIEC.CMK",
      category: "zamki",
      description: "Makro stykowe [JOINT] na górną blaszkę nóżki (60×60). Po dostawieniu do wieńca dolnego samo frezuje otwór Ø16×13 (lub dowolny) w wieńcu (J=1).",
      board: { w: 60, h: 60, t: 18 },
      code: `[VARIJABLE]
_@Ustawienia Poketu Nozki==
_szer_otworu=16
_wys_otworu=16
_promien_zaoblenia=8
_glebokosc_otworu=13
_przesuniecie_x=0
_przesuniecie_y=0
_rodzaj_kieszeni=1
_numer_narzedzia=1
_posuw=2000

[FORMULE]
poz_x=pmaxx/2+przesuniecie_x
poz_y=pmaxy/2+przesuniecie_y

[JOINT]
JX=obj1.visina/2
JY=obj1.debljina+5
JZ=-obj1.sirina/2
AutoOn=1

[POCKET1]
J=1
GB=1
GN=Poket_nozka_wieniec
GD=glebokosc_otworu
GX=poz_x
GY=poz_y
GS=obj2.autost
GK=0
GH=wys_otworu
GW=szer_otworu
GCR=promien_zaoblenia
GSD=1
GXY=80
GFE=posuw
PMT=numer_narzedzia
CUT=rodzaj_kieszeni`
    },
    {
      id: "lehmann-auto",
      name: "Lehmann 57/58/59 — Auto (37/27 mm)",
      filename: "ZAM_AUTO_SZYFROWY_LEHMANN.CMK",
      category: "zamki",
      description: "Parametryczne makro zamka szyfrowego Lehmann. Automatycznie centruje otwór na wysokości i ustawia odsadzenie 37 mm (nakładany) lub 27 mm (bliźniaczy).",
      board: { w: 396, h: 470, t: 18 },
      code: `[VARIJABLE]
_@Ustawienia Zamka Lehmann==
_typ_frontu=0
_krawedz=1
_odmak_nakladany=37
_odmak_blizniaczy=27
_szer_otworu=79.5
_wys_otworu=27.5
_promien_zaoblenia=7
_zapas_przelotu=0.5
_rodzaj_kieszeni=1
_Podaj_Numer_Narzedzia=1
_kat=0
_strona_wiercenia=0

[FORMULE]
odmak=IF(typ_frontu=0;odmak_nakladany;odmak_blizniaczy)
glebokosc_otworu=obj1.debljina+zapas_przelotu
poz_x=IF(krawedz=0;odmak+szer_otworu/2;obj1.visina-odmak-szer_otworu/2)
poz_y=obj1.sirina/2

[POCKET1]
J=0
GB=1
GN=Kieszen
GD=glebokosc_otworu
GX=poz_x
GY=poz_y
GS=strona_wiercenia
GK=kat
GH=wys_otworu
GW=szer_otworu
GCR=promien_zaoblenia
GSD=0
GXY=80
GFE=5
PMT=Podaj_Numer_Narzedzia
CUT=rodzaj_kieszeni

[POTROSNI1]
GB=1
PP1=1
PK1=1
PS1=ZAMEK_SZYFROWY_L`
    },
    {
      id: "lehmann-nak-v2",
      name: "Lehmann — Front Nakładany (statyczny)",
      filename: "ZAM_NAK_SZYFROWY_LEHMANN_v2.CMK",
      category: "zamki",
      description: "Poprawiona wersja statyczna pod front 396×470 mm (otwór 79.5×27.5 mm R7, przelot 18.5 mm, pozycja 319×235).",
      board: { w: 396, h: 470, t: 18 },
      code: `[VARIJABLE]
_@Ustawienia kieszeni==
_poz_x=319
_poz_y=235
_glebokosc_otworu=18.5
_szer_otworu=79.5
_wys_otworu=27.5
_promien_zaoblenia=7
_rodzaj_kieszeni=1
_Podaj_Numer_Narzedzia=1
_kat=0
_strona_wiercenia=0

[POCKET1]
J=0
GB=1
GN=Kieszen
GD=glebokosc_otworu
GX=poz_x
GY=poz_y
GS=strona_wiercenia
GK=kat
GH=wys_otworu
GW=szer_otworu
GCR=promien_zaoblenia
GSD=0
GXY=80
GFE=5
PMT=Podaj_Numer_Narzedzia
CUT=rodzaj_kieszeni`
    },
    {
      id: "lehmann-blizn",
      name: "Lehmann — Front Bliźniaczy (statyczny)",
      filename: "ZAM_BLIZN_SZYFROWY_LEHMANN.CMK",
      category: "zamki",
      description: "Statyczne makro dla frontu bliźniaczego (odsadzenie 27 mm od krawędzi, pozycja X=329, Y=235).",
      board: { w: 396, h: 470, t: 18 },
      code: `[VARIJABLE]
_@Ustawienia kieszeni==
_poz_x=329
_poz_y=235
_glebokosc_otworu=18.5
_szer_otworu=79.5
_wys_otworu=27.5
_promien_zaoblenia=7
_rodzaj_kieszeni=1
_Podaj_Numer_Narzedzia=1
_kat=0
_strona_wiercenia=0

[POCKET1]
J=0
GB=1
GN=Kieszen
GD=glebokosc_otworu
GX=poz_x
GY=poz_y
GS=strona_wiercenia
GK=kat
GH=wys_otworu
GW=szer_otworu
GCR=promien_zaoblenia
GSD=0
GXY=80
GFE=5
PMT=Podaj_Numer_Narzedzia
CUT=rodzaj_kieszeni`
    },
    {
      id: "zawias-35-auto",
      name: "Zawias Puszkowy Ø35 (2 szt. Auto)",
      filename: "ZAWIAS_PUSZKA_35_AUTO.CMK",
      category: "nawierty",
      description: "Dwie puszki Ø35 + nawierty montażowe Ø8 (rozstaw 45 mm, odsadzenie 9.5 mm) automatycznie pozycjonowane od dołu i góry frontu.",
      board: { w: 396, h: 716, t: 18 },
      code: `[VARIJABLE]
_@Ustawienia Zawiasu 35==
_krawedz=0
_odsuniecie_puszki=22.5
_od_gory_dolu=100
_glebokosc_puszki=13
_rozstaw_wkr=45
_przesuniecie_wkr=9.5
_strona_wiercenia=1

[FORMULE]
x_puszka=IF(krawedz=0;odsuniecie_puszki;obj1.visina-odsuniecie_puszki)
x_wkr=IF(krawedz=0;odsuniecie_puszki+przesuniecie_wkr;obj1.visina-odsuniecie_puszki-przesuniecie_wkr)
y_dol=od_gory_dolu
y_gora=obj1.sirina-od_gory_dolu

[DRILL1]
GN=Puszka_dol
GX=x_puszka
GY=y_dol
DIA=35
GD=glebokosc_puszki
GS=strona_wiercenia

[DRILL2]
GN=Wkr_dol_1
GX=x_wkr
GY=y_dol-rozstaw_wkr/2
DIA=8
GD=11
GS=strona_wiercenia

[DRILL3]
GN=Wkr_dol_2
GX=x_wkr
GY=y_dol+rozstaw_wkr/2
DIA=8
GD=11
GS=strona_wiercenia

[DRILL4]
GN=Puszka_gora
GX=x_puszka
GY=y_gora
DIA=35
GD=glebokosc_puszki
GS=strona_wiercenia

[DRILL5]
GN=Wkr_gora_1
GX=x_wkr
GY=y_gora-rozstaw_wkr/2
DIA=8
GD=11
GS=strona_wiercenia

[DRILL6]
GN=Wkr_gora_2
GX=x_wkr
GY=y_gora+rozstaw_wkr/2
DIA=8
GD=11
GS=strona_wiercenia`
    },
    {
      id: "nuta-hdf-auto",
      name: "Nuta na plecy HDF 4 mm (Auto)",
      filename: "NUTA_PLECY_HDF_AUTO.CMK",
      category: "pila",
      description: "Parametryczne nacięcie piłą po całej długości boku lub wieńca w zadanej odległości od tylnej krawędzi.",
      board: { w: 560, h: 720, t: 18 },
      code: `[VARIJABLE]
_@Ustawienia Nuty HDF==
_od_tylu=16
_szerokosc_nuty=4
_glebokosc_nuty=8
_strona_wiercenia=1

[FORMULE]
os_nuty=od_tylu+szerokosc_nuty/2

[PILA1]
GN=Nuta_HDF
GX1=os_nuty
GY1=0
GX2=os_nuty
GY2=obj1.sirina
GW=szerokosc_nuty
GD=glebokosc_nuty
GS=strona_wiercenia`
    }
  ];

  const HARDWARE_CATALOG = [
    {
      id: "hw-lehmann-wood",
      title: "LEHMANN Dial Lock 57 / 58 / 59 (Drewno / Płyta 16–21 mm)",
      code: "ZAMEK_SZYFROWY_L",
      category: "Zamki szyfrowe",
      description: "Oficjalny wykrojnik katalogowy LEHMANN (kod Démos 385503) do płyt meblowych i HPL 16–21 mm. Otwór przelotowy zaokrąglony R7.",
      specs: [
        ["Otwór montażowy", "79.5 × 27.5 mm"],
        ["Promień narożników", "R 7 mm"],
        ["Odsadzenie nakł./bliźn.", "37 / 27 mm"],
        ["Oś obrotu od krawędzi", "14 mm"],
      ],
      presetId: "lehmann-auto",
      generate(opts) {
        return `[VARIJABLE]
_@Ustawienia Zamka Lehmann==
_typ_frontu=${opts.frontType}
_krawedz=${opts.edge}
_odmak_nakladany=${opts.gapNak}
_odmak_blizniaczy=${opts.gapBlizn}
_szer_otworu=79.5
_wys_otworu=27.5
_promien_zaoblenia=7
_zapas_przelotu=0.5
_rodzaj_kieszeni=1
_Podaj_Numer_Narzedzia=1
_kat=0
_strona_wiercenia=0

[FORMULE]
odmak=IF(typ_frontu=0;odmak_nakladany;odmak_blizniaczy)
glebokosc_otworu=obj1.debljina+zapas_przelotu
poz_x=IF(krawedz=0;odmak+szer_otworu/2;obj1.visina-odmak-szer_otworu/2)
poz_y=obj1.sirina/2

[POCKET1]
J=0
GB=1
GN=Kieszen_Lehmann
GD=glebokosc_otworu
GX=poz_x
GY=poz_y
GS=strona_wiercenia
GK=kat
GH=wys_otworu
GW=szer_otworu
GCR=promien_zaoblenia
GSD=0
GXY=80
GFE=5
PMT=Podaj_Numer_Narzedzia
CUT=rodzaj_kieszeni

[POTROSNI1]
GB=1
PP1=1
PK1=1
PS1=ZAMEK_SZYFROWY_L`;
      }
    },
    {
      id: "hw-uchwyt-wpuszczany",
      title: "Uchwyt wpuszczany prostokątny (Kieszeń nieprzelotowa)",
      code: "UCHWYT_WPUSZCZANY",
      category: "Uchwyty",
      description: "Parametryczna kieszeń nieprzelotowa pod uchwyt krawędziowy lub wpuszczany (domyślnie 120 × 35 mm, R6, głębokość 12 mm).",
      specs: [
        ["Domyślny wymiar", "120 × 35 mm"],
        ["Promień", "R 6 mm"],
        ["Głębokość", "12 mm (nieprzelot)"],
        ["Pozycja Y", "Po środku wysokości"],
      ],
      generate(opts) {
        return `[VARIJABLE]
_@Uchwyt Wpuszczany==
_krawedz=${opts.edge}
_od_krawedzi=40
_szer_otworu=35
_wys_otworu=120
_promien_zaoblenia=6
_glebokosc_otworu=12
_rodzaj_kieszeni=0
_Podaj_Numer_Narzedzia=1
_kat=0
_strona_wiercenia=0

[FORMULE]
poz_x=IF(krawedz=0;od_krawedzi+szer_otworu/2;obj1.visina-od_krawedzi-szer_otworu/2)
poz_y=obj1.sirina/2

[POCKET1]
J=0
GB=1
GN=Kieszen_Uchwyt
GD=glebokosc_otworu
GX=poz_x
GY=poz_y
GS=strona_wiercenia
GK=kat
GH=wys_otworu
GW=szer_otworu
GCR=promien_zaoblenia
GSD=0
GXY=80
GFE=5
PMT=Podaj_Numer_Narzedzia
CUT=rodzaj_kieszeni`;
      }
    },
    {
      id: "hw-zawias-35",
      title: "Zawias puszkowy Ø35 (Blum / Hettich / GTV — 45 / 9.5)",
      code: "ZAWIAS_35_STD",
      category: "Zawiasy",
      description: "Komplet nawiertów na dwie puszki Ø35 (głęb. 13 mm) wraz z otworami pod kołki/wkręty Ø8 w standardzie 45 / 9.5 mm.",
      specs: [
        ["Puszka", "Ø35 × 13 mm"],
        ["Odsunięcie osi (K+17.5)", "22.5 mm"],
        ["Wkręty / kołki", "2×Ø8, rozstaw 45 mm"],
        ["Od dołu / góry", "100 mm"],
      ],
      generate(opts) {
        return STARTER_LIBRARY.find(m => m.id === "zawias-35-auto").code.replace(/_krawedz=\d+/, `_krawedz=${opts.edge}`);
      }
    },
    {
      id: "hw-nuta-hdf",
      title: "Nuta piłą pod plecy HDF 4 mm / Profil LED",
      code: "NUTA_PILA",
      category: "Piła / Nuty",
      description: "Automatyczne nacięcie piłą przez całą długość boku/wieńca. Łatwa zmiana szerokości (np. 4 mm pod HDF lub 12 mm pod profil LED).",
      specs: [
        ["Szerokość rzazu", "4 mm (regulowana)"],
        ["Głębokość", "8 mm"],
        ["Od tylnej krawędzi", "16 mm"],
        ["Długość", "Pełna (obj1.sirina)"],
      ],
      generate() {
        return STARTER_LIBRARY.find(m => m.id === "nuta-hdf-auto").code;
      }
    }
  ];

  const CORPUS_REFERENCE = [
    { token: "obj1.visina", group: "Wymiar formatki", desc: "Wymiar formatki wzdłuż osi X (GX). Uwaga: przy obrocie usłojenia w Corpusie może odpowiadać wysokości." },
    { token: "obj1.sirina", group: "Wymiar formatki", desc: "Wymiar formatki wzdłuż osi Y (GY). Połowa wysokości to: obj1.sirina/2." },
    { token: "obj1.debljina", group: "Wymiar formatki", desc: "Grubość płyty (np. 18 lub 19 mm). Przelot z zapasem: obj1.debljina+0.5." },
    { token: "IF(warunek; A; B)", group: "Funkcja", desc: "Jeśli warunek prawdziwy, zwraca A, inaczej B. Separatory to zawsze średniki (;), a równość to jedno '='." },
    { token: "ROUND(x) / ABS(x)", group: "Funkcja", desc: "Zaokrąglenie do liczby całkowitej lub wartość bezwzględna." },
    { token: "MIN(a;b) / MAX(a;b)", group: "Funkcja", desc: "Mniejsza lub większa z podanych wartości." },
    { token: "[VARIJABLE]", group: "Sekcja", desc: "Zmienne widoczne dla użytkownika w oknie elementu. Nazwy zaczynają się od '_' (np. _odmak=37), ale w formułach używasz bez '_' (odmak)." },
    { token: "[FORMULE]", group: "Sekcja", desc: "Wyliczenia wykonywane po kolei z góry na dół przed uruchomieniem obróbek CNC." },
    { token: "[POCKET1]", group: "Obróbka", desc: "Kieszeń/wycięcie: GX, GY (środek), GW (szer.), GH (wys.), GD (głęb.), GCR (promień), CUT (0=kieszeń, 1=kontur)." },
    { token: "[DRILL1] / [RASTER1]", group: "Obróbka", desc: "Wiercenie pojedyncze lub rząd otworów: GX, GY, DIA/GF (średnica), GD (głęb.), GB (liczba), GKX/GKY (skok)." },
    { token: "[PILA1]", group: "Obróbka", desc: "Nacięcie piłą / nuta od punktu (GX1, GY1) do (GX2, GY2), szerokość GW, głębokość GD." },
    { token: "[POTROSNI1]", group: "Lista okuć", desc: "Automatycznie dodaje artykuł do zestawienia okuć w Corpusie (PS1=Kod_Corpus, PK1=ilość)." },
  ];

  const VAR_META = {
    typ_frontu: { label: "Typ frontu", type: "select", options: [["0", "Nakładany (37 mm)"], ["1", "Bliźniaczy (27 mm)"]] },
    krawedz: { label: "Krawędź odniesienia", type: "select", options: [["0", "Lewa krawędź (od 0)"], ["1", "Prawa krawędź (od szer.)"]] },
    rodzaj_kieszeni: { label: "Tryb frezowania (CUT)", type: "select", options: [["0", "0 — Wybieranie kieszeni"], ["1", "1 — Kontur / przelot"]] },
    strona_wiercenia: { label: "Strona obróbki (GS)", type: "select", options: [["0", "0 — Góra / Front"], ["1", "1 — Dół / Lewa strona płyty"]] },
    odmak_nakladany: { label: "Odsadzenie — nakładany (mm)", min: 5, max: 120, step: 0.5 },
    odmak_blizniaczy: { label: "Odsadzenie — bliźniaczy (mm)", min: 5, max: 120, step: 0.5 },
    szer_otworu: { label: "Szerokość otworu GW (mm)", min: 10, max: 300, step: 0.5 },
    wys_otworu: { label: "Wysokość otworu GH (mm)", min: 10, max: 300, step: 0.5 },
    promien_zaoblenia: { label: "Promień narożników R (mm)", min: 0, max: 40, step: 0.5 },
    glebokosc_otworu: { label: "Głębokość GD (mm)", min: 1, max: 40, step: 0.5 },
    zapas_przelotu: { label: "Zapas przelotu (mm)", min: 0, max: 5, step: 0.1 },
    poz_x: { label: "Pozycja X środka (mm)", min: 0, max: 1200, step: 0.5 },
    poz_y: { label: "Pozycja Y środka (mm)", min: 0, max: 1200, step: 0.5 },
    kat: { label: "Obrót GK (°)", min: 0, max: 360, step: 15 },
    Podaj_Numer_Narzedzia: { label: "Numer narzędzia (PMT)", min: 1, max: 20, step: 1 },
    odsuniecie_puszki: { label: "Odsunięcie osi puszki (mm)", min: 18, max: 35, step: 0.5 },
    od_gory_dolu: { label: "Odległość od góry/dołu (mm)", min: 50, max: 250, step: 1 },
    glebokosc_puszki: { label: "Głębokość puszki (mm)", min: 10, max: 16, step: 0.5 },
    rozstaw_wkr: { label: "Rozstaw otworów wkrętów (mm)", min: 32, max: 60, step: 1 },
    przesuniecie_wkr: { label: "Przesunięcie wkrętów (mm)", min: 5, max: 15, step: 0.5 },
    od_tylu: { label: "Odległość od krawędzi (mm)", min: 4, max: 80, step: 0.5 },
    szerokosc_nuty: { label: "Szerokość nuty (mm)", min: 2, max: 24, step: 0.5 },
    glebokosc_nuty: { label: "Głębokość nuty (mm)", min: 2, max: 16, step: 0.5 },
  };

  return {
    STARTER_LIBRARY,
    HARDWARE_CATALOG,
    CORPUS_REFERENCE,
    VAR_META,
  };
})();
