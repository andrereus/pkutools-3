#!/usr/bin/env python3
"""Convert the BLS 4.0 xlsx export into the app's food database format.

Reads data-src/BLS_4_0_2025_DE/BLS_4_0_Daten_2025_DE.xlsx (not committed; free
download at https://blsdb.de after registration, © Max Rubner-Institut) and
writes public/data/bls-nutrients.csv (all languages, for auditing) plus one
JSON per locale: public/data/bls-nutrients-{de,en,es,fr}.json. Each JSON holds
only that locale's name, so no user downloads names they cannot read.

The BLS ships German and English names only. Spanish and French come from
scripts/bls-names-i18n.json (id -> {es, fr}), which is committed; see
scripts/bls-i18n-glossary.md for the terminology those translations follow.
An "en" there replaces an English name the BLS gives to two foods.

Nutrient values are taken over unchanged from the BLS (per 100 g edible
portion). The only transformation is decoding the raw IEEE-754 doubles stored
in the xlsx back to their shortest decimal representation (what Excel
displays), e.g. "9.3000000000000007" -> 9.3. Only the emoji column is added.

Two kinds of food are dropped rather than shown with an unsafe Phe value (a
false 0 is the most dangerous error in a PKU app), and the full list of what
was removed is written to scripts/bls-dropped-foods.txt for auditing:

  1. Phe not determined: the BLS marks it "-". No value can be shown.
  2. Implausible Phe = 0: the BLS stores literal 0, or a trace marker that
     becomes 0, while the food clearly contains protein (> 0.5 g, or two or
     more other amino acids measured). Any real protein contains phenylalanine,
     so that 0 is a data error — the BLS should have written "-". Genuine zeros
     (oils, sugar, spirits, water, salt, single-amino-acid additives like MSG)
     have no protein/amino-acid profile and are kept, and so are trace markers
     on foods that hold no meaningful protein.

Uses only the Python standard library: python3 scripts/bls-convert.py
"""

import csv
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
XLSX = ROOT / "data-src" / "BLS_4_0_2025_DE" / "BLS_4_0_Daten_2025_DE.xlsx"
NAMES_I18N = ROOT / "scripts" / "bls-names-i18n.json"
OUT_CSV = ROOT / "public" / "data" / "bls-nutrients.csv"
OUT_JSON = ROOT / "public" / "data" / "bls-nutrients-{locale}.json"
OUT_DROPPED = ROOT / "scripts" / "bls-dropped-foods.txt"

# Locales the app offers the BLS in; "de" and "en" come from the xlsx itself.
LOCALES = ["de", "en", "es", "fr"]

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"

# BLS component code -> output field (values per 100 g, units as in the BLS:
# phe/protein/fat/carbs/sugar/fiber/salt in g, kcal in kcal)
NUTRIENTS = [
    ("PHE", "phe"),
    ("ENERCC", "kcal"),
    ("PROT625", "protein"),
    ("FAT", "fat"),
    ("CHO", "carbs"),
    ("SUGAR", "sugar"),
    ("FIBT", "fiber"),
    ("NACL", "salt"),
]


def load_shared_strings(zf):
    strings = []
    root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
    for si in root.iter(f"{NS}si"):
        strings.append("".join(t.text or "" for t in si.iter(f"{NS}t")))
    return strings


def col_index(cell_ref):
    letters = re.match(r"[A-Z]+", cell_ref).group()
    idx = 0
    for ch in letters:
        idx = idx * 26 + (ord(ch) - 64)
    return idx - 1


def iter_rows(path):
    """Stream rows of sheet1 as lists (str values as stored, or None)."""
    zf = zipfile.ZipFile(path)
    shared = load_shared_strings(zf)
    with zf.open("xl/worksheets/sheet1.xml") as f:
        row = None
        for event, elem in ET.iterparse(f, events=("start", "end")):
            if event == "start" and elem.tag == f"{NS}row":
                row = []
            elif event == "end" and elem.tag == f"{NS}c":
                ctype = elem.get("t", "n")
                v = elem.find(f"{NS}v")
                if v is None or v.text is None:
                    value = None
                elif ctype == "s":
                    value = shared[int(v.text)]
                else:
                    value = v.text
                idx = col_index(elem.get("r", "")) if elem.get("r") else len(row)
                while len(row) < idx:
                    row.append(None)
                row.append(value)
                elem.clear()
            elif event == "end" and elem.tag == f"{NS}row":
                yield row
                elem.clear()


# Non-numeric BLS value markers. "TR" means detected but not quantified, and
# "<LOD"/"<LOQ" mean below the analytical limit — none of them is a measured
# zero, so they are only written as 0 where a value is mandatory. "-" means the
# value was not determined at all and stays empty (a food without a Phe value is
# dropped; a made-up 0 would be unsafe in a PKU app).
TRACE_MARKERS = {"<LOD", "<LOQ", "<LOD or <LOQ", "TR"}

# The 17 amino acids the BLS lists besides Phe. Used only to detect implausible
# Phe zeros — never written to the output. Component codes -> value columns are
# resolved from the header at runtime.
OTHER_AMINO_ACIDS = [
    "ALA", "ARG", "ASP", "CYSTE", "GLU", "GLY", "HIS", "ILE", "LEU", "LYS",
    "MET", "PRO", "SER", "THR", "TRP", "TYR", "VAL",
]

# A Phe that reaches 0 — whether written as literal "0" or as a trace marker —
# is a data error, not a natural zero, when the food demonstrably contains
# mixed protein: either >0.5 g protein, or two or more other amino acids
# measured (any real protein must contain Phe). Such foods are dropped: the BLS
# should have marked Phe as "-" (not determined), and a false 0 is the most
# dangerous error in a PKU app. Genuine zeros (oils, sugar, spirits, water,
# salt, and single-amino-acid additives such as monosodium glutamate) have no
# protein or amino-acid profile and are kept.
#
# Trace markers get the same treatment as a literal 0 rather than a free pass.
# "TR" means "present but too small to quantify" and "<LOD"/"<LOQ" mean "below
# the analytical limit" — neither is a measured zero, so on a food with real
# protein they are exactly as implausible as a written 0.
#
# Below the threshold a trace Phe is written as 0, and that is a counting
# policy, not a claim of chemical absence: PKU practice treats foods at or
# under ~0.5 g protein/100 g as exchange-free, which is what the foods kept
# here are (tea, coffee, wine, rice drink), so the 0 means "counts as zero".
#
# A few of them report some protein — instant coffee 0.33 g — which looks like
# a contradiction until you read the column: PROT625 is nitrogen x 6.25, and in
# coffee and tea most of that nitrogen is caffeine rather than amino acids. The
# BLS measured all 17 other amino acids in exactly these foods and could
# quantify none of them, so the reported protein is not evidence of Phe.
IMPLAUSIBLE_ZERO_MIN_PROTEIN = 0.5
IMPLAUSIBLE_ZERO_MIN_OTHER_AMINO_ACIDS = 2


def to_number(raw, trace_as_zero=False):
    """Shortest decimal that round-trips to the stored double (Excel display).

    A trace marker becomes None (the value is unknown, not zero) unless the
    caller needs a number. Only Phe does: it is required, so an unknown there
    means dropping the food, and the drop rules above decide that separately.
    For the optional nutrients an omitted value is honest — the app leaves the
    row out rather than claiming the food contains none of it.
    """
    if raw is None or raw == "-":
        return None
    if raw in TRACE_MARKERS:
        return 0 if trace_as_zero else None
    value = float(raw)
    return int(value) if value == int(value) else value


def amino_acid_count(row, amino_columns):
    """How many of the other amino acids are present (> 0) for this row."""
    count = 0
    for col in amino_columns:
        value = to_number(row[col]) if col < len(row) else None
        if value:
            count += 1
    return count


# --- Emoji assignment -------------------------------------------------------
# The emoji shows what a food is. A German name says that in its main part,
# the words before a comma, a bracket or a word like "mit" or "in"
# ("Erdbeeren mit Schlagsahne" are strawberries, "Hering in Tomatensauce" is
# fish), and a compound says it with its end ("Sahneschokolade" is chocolate,
# "Erdbeere" a strawberry and no other berry). So the rules are tried on:
#   1. the ends of the words of the main part;
#   2. anywhere in the main part;
#   3. anywhere in the whole name.
# Each time the rules of the food's BLS main group (first letter of the BLS
# code) come before the shared rules, and the first rule that matches wins,
# so a specific rule comes before a general one ("erdbeer" before "beere",
# the offal of "Rind Leber" before the beef). Then the group's fallback.
# Patterns are regexes matched case-insensitively against the German name.
# A pattern ending in \w* also matches where the word goes on: the animal of
# "Putenschnitzel" or "Rotbarschfilet" names the food, not the cut.

SHARED_RULES = [
    # dishes & prepared
    (r"pizza|flammkuchen", "🍕"),
    # not a town's "Limburger" or "Hamburger Pannfisch"; the plain
    # "Hamburger" is the last shared rule
    (r"(?<!lim)(?<!regens)(?<!straß)(?<!gais)(?<!salz)(?<!ham)burger", "🍔"),
    (r"salat", "🥗"),
    (r"suppe|brühe|bouillon|bouillabaisse|fond|consommé|eintopf|gulasch"
     r"|ragout|labskaus|pichelsteiner|gaisburger marsch", "🍲"),
    (r"spaghetti|makkaroni|lasagne|nudel|teigwaren|tortellini|ravioli|pasta", "🍝"),
    (r"pommes|kroketten", "🍟"),
    (r"kartoffel", "🥔"),
    (r"milchreis|kaiserreis|grießbrei", "🍮"),
    # "Erdbeereis" is ice cream
    (r"(?<!ee)reis\b|wildreis|reisrand|reisfleisch|reisfüllung|risotto|paella"
     r"|pilaw", "🍚"),
    # sweets & baked
    (r"schokolade|schoko|nougat|praline|kakao", "🍫"),
    (r"honig", "🍯"),
    (r"konfitüre|marmelade|gelee\b", "🍓"),
    (r"kuchen(?!brot)|torte", "🍰"),
    (r"keks|plätzchen|lebkuchen", "🍪"),
    (r"waffel", "🧇"),
    (r"(?<!r)eis\b|beereis|eiscreme|sorbet|parfait", "🍨"),
    (r"kaffee|espresso|mokka(?!creme)", "☕"),
    # eggs, dairy, cheese
    (r"\beier|\bei\b|(?:hühner|gänse|enten|puten|wachtel)ei\b|eigelb|eiklar"
     r"|omelett|rührei|spiegelei", "🥚"),
    (r"fleischkäse|leberkäse|kalbskäse|schweinskäse|käsebrät", "🍖"),
    (r"käse|gouda|edamer|emmentaler|camembert|brie|mozzarella|feta|parmesan"
     r"|quark", "🧀"),
    (r"butter(?!milch|blume)", "🧈"),
    (r"joghurt|jogurt|milch|sahne|rahm|kefir|drink", "🥛"),
    # fish & seafood; a German "Krabbe" is a shrimp
    (r"(?:hummer|languste|krebs)\w*", "🦞"),
    (r"(?:garnele|shrimp|krabbe|scampi|meeresfrüchte)\w*", "🦐"),
    (r"(?:tintenfisch|kalmar|sepia|krake|oktopus)\w*", "🦑"),
    (r"auster|muschel|schnecke", "🦪"),
    # "Lachsschinken" and "Lachsbraten" are pork
    (r"(?:fisch|lachs(?!schinken|braten)|forelle|hering|matjes|rollmops|kabeljau"
     r"|dorsch|scholle|seezunge|zander|hecht|karpfen|barsch|makrele|sardine|sardelle"
     r"|schellfisch|steinbutt|heilbutt|sprotte|schleie|renke|\baal\b|kaviar"
     r"|flunder|seeteufel|\bleng\b|brasse|dorade|felchen|saibling|pangasius"
     r"|tilapia)\w*", "🐟"),
    # sausage & meat, as USDA's: cuts 🥩, ham, offal, game and roasts 🍖
    # (wurst before offal so Leberwurst stays a sausage, offal before the
    # animal so "Rind Leber" is offal)
    # "Käsewiener", not "Wiener Schnitzel"
    (r"wurst|würst|würstchen|salami|mortadella|knacker|krainer|\Bwiener"
     r"|aufschnitt|hot dog", "🌭"),
    (r"speck|bacon", "🥓"),
    (r"schinken", "🍖"),
    # not "Weizenkleber" or "herzhaft"
    (r"(?<!k)leber|herz(?!haft)|zunge|niere|bries|hirn|lunge|milz|innereien"
     r"|kutteln", "🍖"),
    (r"(?:huhn|hühner|hähnchen|pute|truthahn|gans|gänse|\bente|ente\b"
     r"|geflügel|wachtel)\w*", "🍗"),
    (r"(?:\breh|hirsch|\bwild(?!reis)|\bhase\b|\bhasen|kaninchen)\w*", "🍖"),
    (r"(?<!ge)braten|frikadelle|boulette|roulade|klopse|eisbein|haxe|kasseler"
     r"|tafelspitz|saumagen|ochsenschwanz|roastbeef|schaschlik", "🍖"),
    (r"schnitzel|steak|kotelett|filet|rind|schwein|kalb|\blamm|lamm\b|hammel"
     r"|schaf|ziege|hack|fleisch|mett", "🥩"),
    # mushrooms, vegetables
    (r"pilz|champignon|pfifferling|morchel|shiitake", "🍄"),
    (r"tomate", "🍅"),
    (r"karotte|möhre|mohrrübe", "🥕"),
    (r"blumenkohl|brokkoli|broccoli", "🥦"),
    (r"spinat|kohl|kraut(?!er)|wirsing|mangold", "🥬"),
    (r"erbse", "🫛"),
    (r"bohne|(?<!p)linse|tofu|soja", "🫘"),
    (r"zucchini|gurke", "🥒"),
    (r"kürbis", "🎃"),
    (r"paprika", "🫑"),
    (r"zwiebel|lauch|porree", "🧅"),
    (r"knoblauch", "🧄"),
    (r"aubergine", "🍆"),
    (r"mais(?!chen)", "🌽"),
    (r"avocado", "🥑"),
    (r"olive", "🫒"),
    (r"spargel|sellerie|fenchel|rübe|rote bete|rote-bete|chicoree"
     r"|schwarzwurzel|topinambur|okra|romanesco|artischocke|bambus|kohlrabi"
     r"|radieschen|rettich|pastinake", "🥕"),
    (r"gemüse|ratatouille|allerlei", "🥬"),
    # nuts & seeds
    (r"erdnuss|nuss|mandel|pistazie|cashew|pekan|macadamia", "🥜"),
    (r"kastanie|marone|sesam|mohn|leinsamen|\bchia|sonnenblumenkern|kürbiskern"
     r"|\bkern", "🌰"),
    # fruit
    (r"banane", "🍌"),
    (r"apfel(?!sine)|äpfel", "🍎"),
    (r"erdbeer", "🍓"),
    (r"kirsche|kirsch(?!wasser)", "🍒"),
    (r"himbeer|heidelbeer|blaubeer|brombeer|johannisbeer|preiselbeer"
     r"|stachelbeer|holunder|cranberr", "🫐"),
    (r"traube", "🍇"),
    (r"pfirsich|nektarine|aprikose|pflaume|zwetsch|mirabelle", "🍑"),
    (r"birne", "🍐"),
    (r"orange|apfelsine|mandarine|clementine|tangerine|grapefruit|pampelmuse", "🍊"),
    (r"zitrone|limette", "🍋"),
    (r"ananas", "🍍"),
    (r"mango\b|papaya", "🥭"),
    (r"kokos\w*", "🥥"),
    (r"wassermelone", "🍉"),
    (r"melone", "🍈"),
    (r"rhabarber", "🥬"),
    (r"saft|nektar|schorle|smoothie", "🧃"),
    (r"frucht|obst|tutti", "🍇"),
    (r"sülze", "🍖"),
    # grains & bread (bread first so Weizenbrot stays bread)
    (r"brot(?!frucht)|brötchen|toast|baguette|grissini", "🍞"),
    (r"brezel", "🥨"),
    (r"flocken|flakes|müsli|porridge|hafer|buchweizen", "🥣"),
    (r"couscous|bulgur|quinoa|hirse|grünkern|graupen|dinkel|grieß|getreide"
     r"|weizen|(?<!fleisch)teig\b", "🌾"),
    # sauces & dips (late so main-ingredient rules win first)
    (r"sauce|soße|salsa|aioli|mayonnaise|remoulade|dressing|salatcreme|ketchup"
     r"|schaum", "🥫"),
    (r"hamburger", "🍔"),
]

GROUP_RULES = {
    # Bread & small baked goods
    "B": [
        (r"brezel|laugen", "🥨"),
        (r"croissant", "🥐"),
        (r"baguette", "🥖"),
        (r"bagel", "🥯"),
        (r"brötchen|semmel|weck", "🥖"),
        (r"toast", "🍞"),
    ],
    # Cereals & grain products
    "C": [
        (r"reiswaffel|maiswaffel", "🍘"),
        (r"müsli|flocken|flakes|porridge|brei|cerealien|crispies", "🥣"),
        (r"mais|popcorn", "🌽"),
        (r"kleie|keim|mehl|grieß|schrot|stärke|graupen", "🌾"),
    ],
    # Long-life bakery & pastries
    "D": [
        (r"waffel", "🧇"),
        (r"brezel|salzstangen|laugen|cracker|kräcker", "🥨"),
        (r"croissant|plunder|blätterteig|hörnchen|teilchen|tasche|täschchen"
         r"|schnecke|ohren", "🥐"),
        (r"berliner|krapfen|donut|spritzkuchen|bällchen|mutzen|knienudel", "🍩"),
        (r"muffin|cupcake", "🧁"),
        (r"strudel|tarte|\bpie\b", "🥧"),
        (r"kuchen|torte|törtchen|stollen|biskuit|baiser|windbeutel|brandteig"
         r"|brandmasse|eclair|rolle|roulade|rehrücken|boden|kranz|schnitte"
         r"|charlotte|schecke", "🍰"),
        (r"keks|plätzchen|zwieback|lebkuchen|spekulatius|makrone|printen"
         r"|gebäck|herzen|eiklarmasse", "🍪"),
    ],
    # Eggs & pasta
    "E": [
        (r"knödel|kloß|klöße|klößchen", "🥟"),
    ],
    # Fruit
    "F": [
        (r"erdbeer", "🍓"),
        (r"saft|nektar|smoothie", "🧃"),
        (r"granatapfel|kaki|sharon|feige|dattel|passionsfrucht|maracuja", "🥭"),
        (r"birne|quitte", "🍐"),
        (r"himbeere|brombeere|heidelbeere|blaubeere|johannisbeere|preiselbeere"
         r"|holunderbeere|stachelbeere|sanddorn|hagebutte|beere", "🫐"),
        (r"traube|rosine|sultanine|korinthe", "🍇"),
        (r"zitrone|limette", "🍋"),
        (r"orange|apfelsine|mandarine|clementine|tangerine|grapefruit|pampelmuse"
         r"|kumquat", "🍊"),
        (r"pfirsich|nektarine|aprikose|pflaume|zwetsch|mirabelle|reneklode", "🍑"),
        (r"wassermelone", "🍉"),
        (r"melone", "🍈"),
        (r"ananas", "🍍"),
        (r"mango|papaya|guave|litschi|cherimoya|kaktusfeige", "🥭"),
        (r"kiwi", "🥝"),
        (r"kokos", "🥥"),
        (r"avocado", "🥑"),
        (r"olive", "🫒"),
        (r"rhabarber", "🥬"),
        (r"banane", "🍌"),
    ],
    # Vegetables
    "G": [
        (r"saft", "🧃"),
        (r"tomate", "🍅"),
        (r"karotte|möhre|mohrrübe", "🥕"),
        (r"paprika", "🫑"),
        (r"chili|peperoni", "🌶️"),
        (r"gurke", "🥒"),
        (r"zucchini", "🥒"),
        (r"aubergine", "🍆"),
        (r"brokkoli|blumenkohl|romanesco", "🥦"),
        (r"mais", "🌽"),
        (r"zwiebel|lauch|porree|schalotte", "🧅"),
        (r"knoblauch|bärlauch", "🧄"),
        (r"kürbis", "🎃"),
        (r"erbse|zuckerschote", "🫛"),
        (r"bohne|linse", "🫘"),
        (r"olive", "🫒"),
        (r"ingwer", "🫚"),
        (r"kartoffel|süßkartoffel", "🥔"),
        (r"avocado", "🥑"),
        (r"spargel|sellerie|fenchel|kohlrabi|radieschen|rettich|rübe|topinambur"
         r"|schwarzwurzel|pastinake|artischocke|bambus|palm(?:en)?herz", "🥕"),
        (r"salat", "🥬"),
    ],
    # Legumes, soy products, nuts, seeds, sprouts
    "H": [
        (r"kokos\w*", "🥥"),
        (r"olive", "🫒"),
        (r"sprossen|keimling", "🌱"),
        (r"drink", "🥛"),
        (r"tofu|soja|tempeh|seitan", "🫘"),
        (r"erdnuss|nuss|mandel|pistazie|cashew|cashewkern|pekan|macadamia"
         r"|nussbutter|nusscreme|nussmus|mandelmus|studentenfutter", "🥜"),
        (r"kastanie|marone|sesam|mohn|lein|chia|kern|samen|saat", "🌰"),
    ],
    # Potatoes & starches
    "K": [
        (r"rotkappe|reizker|hallimasch|trüffel", "🍄"),
        (r"pommes|chips|rösti|puffer", "🍟"),
        (r"kloß|klöße|knödel|gnocchi|schupfnudel", "🥟"),
        (r"maniok|cassava|tapioka|yamswurzel|taro|batate|süßkartoffel", "🥔"),
        (r"stärke|mehl|sago", "🌾"),
    ],
    # Milk & dairy
    "M": [
        # cheese: fat "in der Trockenmasse"
        (r"i\. ?tr\.", "🧀"),
        (r"butter(?!milch)", "🧈"),
        (r"(?<!r)eis\b|beereis|sorbet", "🍨"),
        (r"sahne|rahm|schmand|crème|fraiche", "🥛"),
        (r"pudding|flammeri|dessert|grießbrei|milchreis|mousse|creme", "🍮"),
        (r"joghurt|jogurt|kefir|dickmilch|buttermilch|molke|sauermilch", "🥛"),
        (r"quark|frischkäse|hüttenkäse", "🧀"),
    ],
    # Non-alcoholic beverages
    "N": [
        (r"kaffee|espresso|cappuccino|mokka|macchiato", "☕"),
        (r"eistee", "🥤"),
        (r"\btee\b|tee\b|kräutertee|früchtetee|matetee", "🍵"),
        (r"wasser", "💧"),
        (r"saft|nektar|schorle|smoothie|most|saftgetränk|vitamingetränk", "🧃"),
        (r"limonade|cola|brause|energ", "🥤"),
        (r"kakao|trinkschokolade|malz", "☕"),
    ],
    # Alcoholic beverages
    "P": [
        (r"bier|malzbier|ale|porter|radler|weizen|weisse", "🍺"),
        (r"sekt|champagner|prosecco|schaumwein", "🥂"),
        (r"wein(?!brand)|glühwein|apfelwein|cidre|cider|sherry|portwein|wermut"
         r"|weinschorle|wein-schorle|federweißer", "🍷"),
        (r"likör|cocktail|punsch|bowle|aperitif", "🍸"),
        (r"korn|wodka|rum|whisky|gin|tequila|weinbrand|obstbrand|obstler"
         r"|branntwein|schnaps|spirituose|cognac|calvados|grappa|ouzo|absinth"
         r"|kirschwasser|brand|geist", "🥃"),
    ],
    # Fats & oils
    "Q": [
        (r"käse", "🧀"),
        (r"olivenöl", "🫒"),
        (r"öl", "🫗"),
        (r"butter|margarine|schmalz|talg|fett|creme", "🧈"),
    ],
    # Condiments, seasonings, baking ingredients
    "R": [
        (r"salz", "🧂"),
        (r"essig", "🫙"),
        (r"senf|ketchup|mayonnaise|remoulade|dressing|sauce|soße|dip|chutney"
         r"|tomatenmark|paste", "🥫"),
        (r"(?:flammeri|pudding)\w*", "🍮"),
        (r"petersilie|dill|schnittlauch|basilikum|kräuter|minze|rosmarin|thymian"
         r"|oregano|salbei|estragon|kerbel|koriander|lorbeer", "🌿"),
        (r"pfeffer|curry|zimt|muskat|kümmel|anis|nelke|kardamom|safran|vanille"
         r"|paprika|chili|ingwer|kurkuma|gewürz", "🌶️"),
        (r"hefe|backpulver|gelatine|pektin|verdickung", "🌾"),
        (r"brotaufstrich|aufstrich", "🥫"),
        (r"creme|krem", "🍰"),
    ],
    # Sugar, sweets, ice cream
    "S": [
        (r"(?<!r)eis\b|beereis|sorbet|parfait", "🍨"),
        (r"konfitüre|marmelade|gelee|fruchtaufstrich|pflaumenmus", "🍓"),
        (r"sirup|dicksaft|melasse|apfelkraut|birnenkraut|rübenkraut", "🍯"),
        (r"weinbrand", "🍫"),
        (r"marzipan|krokant|halva", "🍬"),
        (r"bonbon|karamell|toffee|gummi|lakritz|dragee|kaubonbon|brausepulver"
         r"|schaumkuss|schokokuss", "🍬"),
        (r"müsliriegel|riegel", "🍫"),
        (r"zucker|süßstoff|fondant", "🍬"),
    ],
    # Fish & seafood
    "T": [
        (r"surimi", "🦀"),
        (r"(?:hummer|languste|krebs)\w*", "🦞"),
        (r"(?:garnele|shrimp|krabbe|scampi|meeresfrüchte)\w*", "🦐"),
        (r"(?:tintenfisch|kalmar|sepia|krake|oktopus)\w*", "🦑"),
        (r"(?:auster|muschel|schnecke)\w*", "🦪"),
        # everything else in this group is fish ("Schafskopf" is a sea bream)
        (r".", "🐟"),
    ],
    # Meat (red meat cuts)
    "U": [
        (r"speck|bacon", "🥓"),
        (r"schinken", "🍖"),
        (r"knochen", "🦴"),
        (r"roastbeef", "🥩"),
    ],
    # Poultry, game, offal
    "V": [
        (r"(?:leber|niere|herz|zunge|hirn|bries|magen|innereien|blut|lunge|milz"
         r"|euter|pansen)\w*", "🍖"),
        (r"(?:huhn|hühner|hähnchen|hahn|pute|truthahn|gans|gänse|ente|geflügel"
         r"|wachtel|taube|strauß|poularde|fasan)\w*", "🍗"),
        (r"(?:wildschwein|reh|hirsch|hase|kaninchen|rentier|elch|wild)\w*", "🍖"),
        (r"pastete|paste", "🍖"),
    ],
    # Sausages & processed meat
    "W": [
        (r"schinken(?!wurst)", "🍖"),
        (r"speck|bacon", "🥓"),
        (r"pastete", "🍖"),
        (r"torte|kuchen", "🥧"),
    ],
    # Dishes & prepared foods (X: mostly savory dishes, Y: menus/composites)
    "X": [
        (r"salat", "🥗"),
        (r"^\S*(sauce|soße)|mayonnaise|remoulade|dressing|marinade|ketchup|pesto"
         r"|dip\b", "🥫"),
        (r"sandwich|belegt", "🥪"),
        (r"döner|kebab|gyros|schawarma", "🥙"),
        (r"wrap|burrito|enchilada|fajita", "🌯"),
        (r"taco", "🌮"),
        (r"sushi|maki", "🍣"),
        (r"curry", "🍛"),
        (r"frühlingsrolle|maultasche|wan tan|dim sum|kloß|klöße|klößchen|knödel"
         r"|nockerl|pirogge", "🥟"),
        (r"pfannkuchen|cr[eê]pe|eierkuchen|palatschinke|schmarren|püfferchen"
         r"|plinse", "🥞"),
        (r"kartoffelpuffer|reibekuchen|\brösti|geröstel", "🥔"),
        (r"kohlroulade|krautwickel", "🥬"),
        (r"auflauf|gratin|moussaka|pfanne|ragout|gulasch|geschnetzelt|frikassee"
         r"|chili (con|sin) carne", "🍲"),
        (r"flammkuchen", "🍕"),
        (r"pastete|quiche|\bpie\b|kuchen|torte", "🥧"),
        (r"blätterteigtasche", "🥐"),
        (r"püree|brei|kaltschale", "🥣"),
        (r"tsatsiki|zaziki", "🥒"),
    ],
    "Y": [
        (r"salat", "🥗"),
        (r"^\S*(sauce|soße)|mayonnaise|remoulade|dressing", "🥫"),
        (r"sandwich|belegt", "🥪"),
        (r"döner|kebab|gyros", "🥙"),
        (r"wrap|burrito", "🌯"),
        (r"sushi|maki", "🍣"),
        (r"curry", "🍛"),
        # "Salzburger Nockerl" is a soufflé
        (r"salzburger", "🍮"),
        (r"kloß|klöße|klößchen|knödel|nockerl|maultasche|frühlingsrolle"
         r"|dampfnudel|rohrnudel", "🥟"),
        (r"pfannkuchen|cr[eê]pe|eierkuchen|schmarren|püfferchen|plinse|waffel",
         "🥞"),
        (r"arme ritter", "🍞"),
        (r"pudding|mousse|dessert|kompott|grütze|creme|crème|tiramisu"
         r"|pannacotta|zabaione|charlotte|schnee\b", "🍮"),
        (r"scheiterhaufen|savarin|plotzer|michel|baba\b", "🍰"),
        (r"auflauf|gratin|moussaka|pfanne|risotto|frikassee|topf", "🍲"),
    ],
}

GROUP_FALLBACK = {
    "B": "🍞",  # bread
    "C": "🌾",  # cereals
    "D": "🍪",  # pastries
    "E": "🍝",  # pasta
    "F": "🍇",  # fruit
    "G": "🥬",  # vegetables
    "H": "🫘",  # legumes
    "K": "🥔",  # potatoes
    "M": "🥛",  # dairy
    "N": "🥤",  # beverages
    "P": "🍸",  # alcohol
    "Q": "🧈",  # fats
    "R": "🧂",  # condiments
    "S": "🍬",  # sweets
    "T": "🐟",  # fish
    "U": "🥩",  # meat
    "V": "🍖",  # poultry/game/offal
    "W": "🌭",  # sausage
    "X": "🍽️",  # dishes
    "Y": "🍽️",  # dishes
}


# Endings a word can carry after the food it names: "Erdbeeren", "Kartoffeln"
WORD_END = r"(?:e|n|en|s|es|er|ern)?$"


def compile_rules():
    """Each rule as (pattern at a word's end, pattern anywhere, emoji)."""
    def compiled(rules):
        return [(re.compile(f"(?:{p}){WORD_END}", re.I), re.compile(p, re.I), e)
                for p, e in rules]
    return ({group: compiled(rules) for group, rules in GROUP_RULES.items()},
            compiled(SHARED_RULES))


def main_part(name):
    """The name before its first comma, without brackets, and before a word
    that adds something to the food ("mit", "ohne", "für", "aus", "in", "im").
    A comma between digits is a decimal one ("Joghurt 1,5 % Fett")."""
    head = re.split(r"(?<!\d),(?![^(]*\))", name, maxsplit=1)[0]
    head = re.sub(r"\([^)]*\)", " ", head)
    return re.split(r"\s+(?:mit|ohne|für|aus|in|im)\s+", head, maxsplit=1)[0]


def assign_emoji(code, name_de, group_rules, shared_rules):
    rules = group_rules.get(code[0], []) + shared_rules
    head = main_part(name_de)
    words = re.findall(r"[\w-]+", head)
    for word_end, _, emoji in rules:
        if any(word_end.search(word) for word in words):
            return emoji
    for text in (head, name_de):
        for _, anywhere, emoji in rules:
            if anywhere.search(text):
                return emoji
    return GROUP_FALLBACK.get(code[0], "🍽️")


def main():
    if not XLSX.exists():
        sys.exit(f"Source file not found: {XLSX}")
    if not NAMES_I18N.exists():
        sys.exit(f"Translation file not found: {NAMES_I18N}")

    with open(NAMES_I18N, encoding="utf-8") as f:
        names_i18n = json.load(f)

    rows = iter_rows(XLSX)
    header = next(rows)

    def resolve_column(code):
        matches = [i for i, h in enumerate(header) if h and h.startswith(f"{code} ")
                   and "Datenherkunft" not in h and "Referenz" not in h]
        if len(matches) != 1:
            sys.exit(f"Expected exactly one column for {code}, found {len(matches)}")
        return matches[0]

    columns = {field: resolve_column(code) for code, field in NUTRIENTS}
    phe_col = columns["phe"]
    amino_columns = [resolve_column(code) for code in OTHER_AMINO_ACIDS]

    group_rules, shared_rules = compile_rules()
    items = []
    fallback_hits = Counter()
    dropped_missing = []
    dropped_bad_zero = []
    untranslated = []
    for row in rows:
        if not row or not row[0]:
            continue
        code = row[0]
        # Single spaces: some BLS names end in a space or hold two in a row
        name_de, name_en = (" ".join(name.split()) for name in (row[1], row[2]))
        name_en = names_i18n.get(code, {}).get("en", name_en)
        item = {"id": code, "de": name_de, "en": name_en}
        for _, field in NUTRIENTS:
            item[field] = to_number(row[columns[field]], trace_as_zero=(field == "phe"))
        if item["phe"] is None:
            dropped_missing.append(f"{code} {name_de}")
            continue
        # A Phe of 0 — written as such or reached via a trace marker — is an
        # error when the food clearly contains protein; such entries should
        # have been "-" and are dropped.
        if (row[phe_col] == "0" or row[phe_col] in TRACE_MARKERS) and (
            (item["protein"] or 0) > IMPLAUSIBLE_ZERO_MIN_PROTEIN
            or amino_acid_count(row, amino_columns) >= IMPLAUSIBLE_ZERO_MIN_OTHER_AMINO_ACIDS
        ):
            dropped_bad_zero.append(f"{code} {name_de}")
            continue
        # Only kept foods need names: a food added by a later BLS release has no
        # translation yet and falls back to English rather than showing nothing.
        translations = names_i18n.get(code)
        if translations is None:
            untranslated.append(f"{code} {name_de}")
            translations = {"es": name_en, "fr": name_en}
        item["es"], item["fr"] = translations["es"], translations["fr"]
        emoji = assign_emoji(code, name_de, group_rules, shared_rules)
        if emoji == GROUP_FALLBACK.get(code[0]):
            fallback_hits[code[0]] += 1
        item["emoji"] = emoji
        items.append(item)

    fieldnames = ["id"] + LOCALES + [f for _, f in NUTRIENTS] + ["emoji"]
    with open(OUT_CSV, "w", newline="", encoding="utf-8") as f:
        # The csv module defaults to CRLF, which makes git report every row as
        # trailing whitespace (`git diff --check`).
        writer = csv.DictWriter(f, fieldnames=fieldnames, lineterminator="\n")
        writer.writeheader()
        writer.writerows(items)

    # One file per locale, each with only that locale's name under "name".
    for locale in LOCALES:
        localized = [
            {"id": item["id"], "name": item[locale],
             **{field: item[field] for _, field in NUTRIENTS},
             "emoji": item["emoji"]}
            for item in items
        ]
        with open(str(OUT_JSON).format(locale=locale), "w", encoding="utf-8") as f:
            json.dump(localized, f, ensure_ascii=False, indent=2, separators=(",", ":"))
            f.write("\n")

    # Record exactly which foods were removed, so the drop rules are auditable.
    with open(OUT_DROPPED, "w", encoding="utf-8") as f:
        f.write(f"# Phe not determined (marker '-'): {len(dropped_missing)}\n")
        f.write("\n".join(dropped_missing))
        f.write(f"\n\n# Implausible Phe = 0, written as 0 or as a trace marker "
                f"(protein > {IMPLAUSIBLE_ZERO_MIN_PROTEIN} g or "
                f">= {IMPLAUSIBLE_ZERO_MIN_OTHER_AMINO_ACIDS} other amino acids present): "
                f"{len(dropped_bad_zero)}\n")
        f.write("\n".join(dropped_bad_zero))
        f.write("\n")

    print(f"{len(items)} foods written to {OUT_CSV.name} and "
          f"{OUT_JSON.name.format(locale='|'.join(LOCALES))}")
    if untranslated:
        print(f"WARNING: {len(untranslated)} foods without es/fr translation "
              f"(English name used): {', '.join(untranslated[:5])}"
              f"{' ...' if len(untranslated) > 5 else ''}")
    print(f"{len(dropped_missing)} foods dropped: Phe not determined ('-')")
    print(f"{len(dropped_bad_zero)} foods dropped: implausible Phe = 0 (see {OUT_DROPPED.name})")
    print("group fallback emojis used:",
          dict(sorted(fallback_hits.items())), f"(total {sum(fallback_hits.values())})")


if __name__ == "__main__":
    main()
