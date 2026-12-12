#!/usr/bin/env python3
"""Fill the app's USDA food list with nutrient values from FoodData Central.

Reads data-src/FoodData_Central_sr_legacy_food_json_2018-04.json (not
committed; free download at https://fdc.nal.usda.gov/download-datasets, "SR
Legacy" as JSON, public domain) and rewrites public/data/usda-phe-kcal.json
plus public/data/usda-phe-kcal.csv (the same rows, for auditing). SR Legacy is
the final release of that database, so there is no newer file to fetch.

The USDA publishes English names only. The German, Spanish and French names
exist nowhere but in usda-phe-kcal.json, which is committed, so that file is
both input and output: its foods and names are kept, and every number is read
fresh from the download. Foods are matched by their NDB number, which is the
"id". The emoji are assigned on every run from the English name and the
food's USDA category (see "Emoji assignment" below).

Foods whose Phe reads 0 although they demonstrably contain protein are dropped
rather than shown with an unsafe value (a false 0 is the most dangerous error
in a PKU app). The rule is the one scripts/bls-convert.py applies: more than
0.5 g protein, or two or more other amino acids measured. Any real protein
contains phenylalanine, so that 0 is a gap in the data. Genuine zeros (oils,
spirits, water, salt) have neither and are kept. The rule is evaluated on the
download rather than on the list, so scripts/usda-dropped-foods.txt names the
removed foods on every run, also once they have left the list.

Values are per 100 g edible portion. Phe, kcal, protein, fat, sugar and fiber
are taken over unchanged. Two fields are calculated, because the USDA does not
publish them in the form the app and the BLS use:

  salt   Sodium x 2.5, the salt equivalent as Regulation (EU) No 1169/2011
         defines it for food labels. The USDA lists sodium only.
  carbs  "Carbohydrate, by difference" minus total dietary fiber. The USDA
         figure includes fiber; EU labels and the BLS state the available
         carbohydrates without it, and the app lists fiber on a row of its
         own. Where fiber was not determined the subtraction is impossible
         and carbs stays empty, unless the food has no carbohydrates at all.

A nutrient the USDA did not determine is left empty rather than written as 0;
the app then leaves that row out instead of claiming the food contains none.

Uses only the Python standard library: python3 scripts/usda-convert.py
"""

import csv
import json
import re
import sys
from collections import Counter
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "data-src" / "FoodData_Central_sr_legacy_food_json_2018-04.json"
OUT_JSON = ROOT / "public" / "data" / "usda-phe-kcal.json"
OUT_CSV = ROOT / "public" / "data" / "usda-phe-kcal.csv"
OUT_DROPPED = ROOT / "scripts" / "usda-dropped-foods.txt"

LOCALES = ["en", "de", "es", "fr"]

# FoodData Central nutrient id -> (working name, unit the download must use).
# The unit is asserted because every conversion below depends on it.
SOURCE_NUTRIENTS = {
    1217: ("phe", "g"),  # Phenylalanine
    1008: ("kcal", "kcal"),  # Energy
    1003: ("protein", "g"),  # Protein
    1004: ("fat", "g"),  # Total lipid (fat)
    1005: ("carbs_total", "g"),  # Carbohydrate, by difference
    2000: ("sugar", "g"),  # Total Sugars
    1079: ("fiber", "g"),  # Fiber, total dietary
    1093: ("sodium", "mg"),  # Sodium, Na
}

# Output fields in file order (g per 100 g, kcal in kcal). Phe and kcal are
# required; the others may be empty.
FIELDS = ["phe", "kcal", "protein", "fat", "carbs", "sugar", "fiber", "salt"]
REQUIRED = ["phe", "kcal"]

# mg sodium -> g salt
SODIUM_MG_TO_SALT_G = Decimal("2.5") / 1000

# FoodData Central ids of the 17 amino acids listed besides Phe (tryptophan
# 1210 to serine 1227, without phenylalanine 1217). Used only to detect
# implausible Phe zeros — never written to the output.
OTHER_AMINO_ACIDS = set(range(1210, 1228)) - {1217}

# A Phe of 0 is a data error, not a natural zero, when the food demonstrably
# contains mixed protein. Same thresholds as in scripts/bls-convert.py.
IMPLAUSIBLE_ZERO_MIN_PROTEIN = Decimal("0.5")
IMPLAUSIBLE_ZERO_MIN_OTHER_AMINO_ACIDS = 2

# --- Emoji assignment -------------------------------------------------------
# Same approach as the BLS emoji in scripts/bls-convert.py, and mostly the
# same emoji for the same food. First match wins:
#
#   1. The rules of the food's USDA category, searched in the whole name.
#      They cover what the start of the name hides ("Pork, cured, ham") and
#      words that mean something else in that category ("Ostrich, oyster").
#   2. The shared rules, tried on one comma-separated part of the name after
#      another. USDA names run from the food to its details ("Cookies,
#      chocolate chip"), so the first part that matches decides. Brand and
#      product names in capitals are left out here (OLIVE GARDEN is no
#      olive), and so is a "with ...", "without ..." or "no ..." phrase
#      ("chicken parmesan without pasta" is chicken).
#   3. The category's fallback.
#
# Patterns are regexes, matched case-insensitively as whole words; a plural
# "s" or "es" may follow ("peach" matches "peaches", not "peachy").

SHARED_RULES = [
    # dishes
    (r"soy sauce|tamari|teriyaki|worcestershire", "🥫"),
    (r"pizza", "🍕"),
    (r"\w*burger", "🍔"),
    (r"hot ?dog|corn ?dog", "🌭"),
    (r"sandwich|sub|submarine", "🥪"),
    (r"burrito|enchilada|wrap|fajita|chimichanga", "🌯"),
    (r"taco|taquito|nachos|tostada", "🌮"),
    (r"tamale", "🫔"),
    (r"quesadilla|arepa|pupusa|tortilla|pita|naan|chapati|frybread", "🫓"),
    (r"empanada|egg roll|spring roll|wonton|dumpling|pierogi|potsticker", "🥟"),
    (r"falafel", "🧆"),
    (r"juice|nectar", "🧃"),
    (r"soup|stew|chowder|gumbo|bisque|broth|bouillon|consomme|chili|goulash", "🍲"),
    (r"curry", "🍛"),
    (r"sushi", "🍣"),
    (r"(?<!fruit )salad(?! dressing)|coleslaw", "🥗"),
    (r"pot pie|quiche", "🥧"),
    (r"spaghetti|macaroni|lasagna|lasagne|noodle|pasta|ravioli|tortellini"
     r"|vermicelli|linguine|fettuccine|manicotti|chow mein|lo mein", "🍝"),
    (r"french fries|fries|french fried|hash brown|tater tots", "🍟"),
    (r"pancake|crepe|french toast|blintz", "🥞"),
    (r"waffle", "🧇"),
    (r"pudding|custard|flan|mousse|rennin", "🍮"),
    (r"cereal|granola|muesli|oat|oatmeal|porridge|grits|farina"
     r"|cream of wheat|cream of rice", "🥣"),
    (r"rice cake|corn cake|rice cracker|rice biscuit", "🍘"),
    (r"rice|arroz|risotto|pilaf|jambalaya", "🍚"),
    (r"potato", "🥔"),
    # baked goods
    (r"pretzel", "🥨"),
    (r"croissant|danish|cinnamon (roll|bun)|sweet roll|pastry|pastries|phyllo", "🥐"),
    (r"bagel", "🥯"),
    (r"doughnut|donut|bunuelo|churro", "🍩"),
    (r"english muffin", "🍞"),
    (r"muffin|cupcake", "🧁"),
    (r"pie|strudel|tart|turnover|cobbler", "🥧"),
    (r"cake|cheesecake|coffeecake|shortcake|brownie|cream puff|eclair"
     r"|frosting|icing", "🍰"),
    (r"cookie|wafer|biscotti|graham|macaroon|gingersnap", "🍪"),
    (r"cracker|matzo|melba toast|zwieback", "🥨"),
    (r"roll|breadstick|baguette", "🥖"),
    (r"bread|toast|biscuit|bun|crouton|stuffing|hush pupp(y|ie)|popover|scone", "🍞"),
    # sweets
    (r"ice cream|ice milk|frozen yogurt|sherbet|sorbet|sundae|ices|popsicle"
     r"|frozen novelt(y|ie)", "🍨"),
    (r"chocolate|cocoa|fudge|bar", "🍫"),
    (r"honey|syrup|molasses", "🍯"),
    (r"jam|jell(y|ie)|marmalade|preserves|fruit butter|apple butter", "🍓"),
    (r"cand(y|ie)|caramel|marshmallow|licorice|gum|toffee|lollipop|gumdrop"
     r"|nougat|marzipan|halvah|butterscotch|sugar(?!-apple)|sweetener", "🍬"),
    # meat (sausage before offal so liverwurst stays a sausage)
    (r"sausage|frankfurter|\w*wurst|bologna|salami|pepperoni|kielbasa|chorizo"
     r"|mortadella|braunschweiger|wiener", "🌭"),
    (r"bacon|salt pork|pork skin|pork rind|crackling", "🥓"),
    (r"ham|prosciutto", "🍖"),
    (r"chicken|turkey|duck|goose|poultry|hen|capon|quail|pheasant|squab"
     r"|ostrich|emu", "🍗"),
    (r"liver|tripe|tongue|gizzard|giblet|sweetbread|chitterling|pate", "🍖"),
    (r"game|venison|deer|elk|bison|buffalo|moose|caribou|antelope|boar"
     r"|rabbit|squirrel|beaver|muskrat|opossum|raccoon|bear|seal|oogruk|whale"
     r"|walrus|sea lion|horse", "🍖"),
    (r"beef|steak|pork|veal|lamb|mutton|goat|meatball|meatloaf|meat loaf"
     r"|pastrami|jerky", "🥩"),
    # fish & seafood
    (r"shrimp|prawn|scampi", "🦐"),
    (r"crab", "🦀"),
    (r"lobster|crayfish|crawfish|langostino", "🦞"),
    (r"squid|calamari|octopus|cuttlefish", "🦑"),
    (r"oyster|clam|mussel|scallop|whelk|abalone|conch|snail", "🦪"),
    (r"\w*fish|salmon|tuna|cod|trout|herring|sardine|anchov(y|ie)|mackerel"
     r"|halibut|tilapia|pollock|haddock|flounder|perch|bass|carp|pike|eel|roe"
     r"|caviar|smelt|surimi", "🐟"),
    # eggs & dairy (nut butters first: peanut butter is no butter)
    (r"egg|yolk|omelet", "🥚"),
    (r"cheese|mozzarella|parmesan|parmigiana|ricotta|cheddar", "🧀"),
    (r"(peanut|almond|cashew|nut) butter", "🥜"),
    (r"(sesame|sunflower seed) butter", "🌰"),
    (r"butter|ghee", "🧈"),
    (r"milk|buttermilk|yogurt|yoghurt|kefir|cream|eggnog|whey|creamer", "🥛"),
    # vegetables
    (r"mushroom|fungi|shiitake|portabella|chanterelle|morel|enoki|maitake", "🍄"),
    (r"tomato|tomatillo", "🍅"),
    (r"corn|cornmeal|hominy|succotash|polenta|masa", "🌽"),
    (r"pea", "🫛"),
    (r"carrot", "🥕"),
    (r"broccoli|cauliflower", "🥦"),
    (r"lettuce|spinach|cabbage|kale|collard|chard|arugula|endive|escarole"
     r"|radicchio|chicory|cress|watercress|bok choy|sauerkraut|brussels sprouts"
     r"|greens|leaves|seaweed|kelp|lambsquarters|purslane|dock|nettle", "🥬"),
    (r"bean|broadbean|mothbean|fava|lentil|chickpea|garbanzo|soybean|edamame"
     r"|tofu|tempeh|soy|natto|hummus|cowpea|blackeyes|lupin|frijoles"
     r"|habichuelas", "🫘"),
    (r"cucumber|zucchini|pickle|gherkin|gourd|chayote", "🥒"),
    (r"pumpkin|squash", "🎃"),
    (r"pepper|pimento|pimiento", "🫑"),
    (r"onion|leek|shallot|scallion|chive", "🧅"),
    (r"garlic", "🧄"),
    (r"eggplant", "🍆"),
    (r"avocado|guacamole", "🥑"),
    (r"ginger", "🫚"),
    (r"sprout|sprouted|alfalfa", "🌱"),
    (r"cactus|nopal|agave", "🌵"),
    (r"asparagus|celery|celeriac|fennel|beet|turnip|radish|parsnip|rutabaga"
     r"|kohlrabi|salsify|okra|artichoke|bamboo shoot|hearts? of palm|burdock"
     r"|jicama|yambean|lotus root|horseradish|daikon", "🥕"),
    (r"cassava|yam|taro|yautia|tapioca", "🥔"),
    (r"basil|parsley|dill|rosemary|thyme|oregano|sage|mint|peppermint"
     r"|spearmint|tarragon|cilantro|coriander|bay leaf|marjoram|chervil"
     r"|lemon ?grass", "🌿"),
    # nuts & seeds
    (r"coconut", "🥥"),
    (r"chestnut|acorn|ginkgo", "🌰"),
    (r"peanut|almond|walnut|pecan|cashew|pistachio|hazelnut|filbert|macadamia"
     r"|brazilnut|pine nut|nut|hickorynut|pilinut|beechnut", "🥜"),
    (r"seed|sesame|tahini|flaxseed|chia|sunflower|hemp", "🌰"),
    # fruit
    (r"prickly pear|pomegranate|fig|date|persimmon|passion ?fruit|granadilla"
     r"|mango|papaya|guava|lychee|litchi|longan|cherimoya|jackfruit|durian"
     r"|carambola|feijoa|sapote|sapodilla|loquat|mangosteen|rambutan|tamarind"
     r"|breadfruit|soursop|sugar-apple|sweetsop|jujube|pitanga|rose-apple", "🥭"),
    (r"banana|plantain", "🍌"),
    (r"strawberr(y|ie)", "🍓"),
    (r"pineapple", "🍍"),
    (r"apple|applesauce|crabapple", "🍎"),
    (r"cherr(y|ie)|chokecherr(y|ie)|acerola", "🍒"),
    (r"zante currant|raisin|grape|sultana", "🍇"),
    (r"\w*berr(y|ie)|currant", "🫐"),
    (r"peach|nectarine|apricot|plum|prune", "🍑"),
    (r"pear|quince", "🍐"),
    (r"lemon|lime", "🍋"),
    (r"orange|tangerine|mandarin|clementine|grapefruit|pummelo|pomelo|kumquat"
     r"|tangelo", "🍊"),
    (r"kiwi|kiwifruit", "🥝"),
    (r"watermelon", "🍉"),
    (r"melon|cantaloupe|honeydew|casaba", "🍈"),
    (r"olive", "🫒"),
    (r"rhubarb", "🥬"),
    # grains
    (r"flour|bran|wheat|barley|rye|millet|quinoa|couscous|bulgur|semolina"
     r"|sorghum|spelt|teff|amaranth|buckwheat|triticale|germ|starch|grain", "🌾"),
    # condiments (late, so the main ingredient wins first)
    (r"vinegar", "🫙"),
    (r"sauce|gravy|salsa|ketchup|catsup|mayonnaise|mustard|relish|dip|pesto"
     r"|marinara", "🥫"),
]

OFFAL = (r"variety meats|by-products|liver|kidney|heart|tongue|brain"
         r"|sweetbread|thymus|spleen|lung|pancreas|tripe|chitterling")

CATEGORY_RULES = {
    "Beef Products": [
        (OFFAL, "🍖"),
    ],
    "Pork Products": [
        (OFFAL, "🍖"),
        (r"bacon|salt pork|pork skin|pork rind", "🥓"),
        (r"ham", "🍖"),
    ],
    "Lamb, Veal, and Game Products": [
        (OFFAL, "🍖"),
        (r"game meat|bison", "🍖"),
    ],
    "Poultry Products": [
        (r"chicken|turkey|duck|goose|ostrich|emu|squab|quail|pheasant"
         r"|guinea hen|poultry|capon|foie gras", "🍗"),
    ],
    "Sausages and Luncheon Meats": [
        (r"(chicken|turkey) breast", "🍗"),
        (r"sausage|frankfurter|cheesefurter|\w*wurst|bologna|salami|pepperoni"
         r"|kielbasa|chorizo|mortadella|braunschweiger|luncheon|loaf"
         r"|liver cheese", "🌭"),
        (r"bacon", "🥓"),
        (r"ham|pate", "🍖"),
        (r"spread", "🥫"),
    ],
    "Fruits and Fruit Juices": [
        (r"fruit cocktail|fruit salad|mixed fruit", "🍇"),
    ],
    "Vegetables and Vegetable Products": [
        (r"french fried|fries|hash brown|potato puffs|o'brien", "🍟"),
        (r"corn pudding", "🌽"),
        (r"leaves|greens|leafy tips", "🥬"),
        (r"chili|chile|jalapeno|serrano|chipotle|ancho|pasilla|hungarian", "🌶️"),
        (r"squash, summer|zucchini|crookneck|scallop", "🥒"),
        (r"squash", "🎃"),
    ],
    "Legumes and Legume Products": [
        (r"soymilk|soy milk", "🥛"),
    ],
    "Nut and Seed Products": [
        (r"coconut", "🥥"),
        (r"chestnut|acorn|ginkgo|seed", "🌰"),
        (r"nut", "🥜"),
    ],
    "Cereal Grains and Pasta": [
        (r"spaghetti|macaroni|noodle|pasta|vermicelli", "🍝"),
        (r"corn|cornmeal|cornstarch|hominy|masa", "🌽"),
        (r"flour|bran|germ|starch|semolina", "🌾"),
    ],
    "Breakfast Cereals": [
        (r"incaparina", "🥣"),
    ],
    "Baked Products": [
        (r"leavening agents", "🌾"),
        (r"muffins, english|sandwich bread", "🍞"),
    ],
    "Sweets": [
        (r"pudding|custard|flan|mousse|rennin|gelatin", "🍮"),
        (r"ice cream|frozen yogurt|sherbet|sorbet|ices", "🍨"),
        (r"frosting|icing", "🍰"),
        (r"syrup|molasses", "🍯"),
        (r"jam|jell(y|ie)|marmalade|preserves", "🍓"),
        (r"chocolate|cocoa|fudge", "🍫"),
    ],
    "Snacks": [
        (r"popcorn", "🍿"),
        (r"pretzel|sesame sticks", "🥨"),
        (r"granola|bar", "🍫"),
        (r"cracker", "🍘"),
        (r"trail mix|oriental mix", "🥜"),
        (r"pork skin", "🥓"),
        (r"beef stick|jerky", "🥩"),
        (r"banana chips", "🍌"),
        (r"tortilla chips", "🌽"),
        (r"chips|crisps|sunchips", "🍟"),
    ],
    "Spices and Herbs": [
        (r"salt", "🧂"),
        (r"vinegar", "🫙"),
        (r"\w+ seed", "🌶️"),
        (r"mustard", "🥫"),
        (r"garlic", "🧄"),
        (r"onion", "🧅"),
        (r"basil|parsley|dill weed|rosemary|thyme|oregano|sage|mint|peppermint"
         r"|spearmint|tarragon|cilantro|coriander leaf|bay leaf|marjoram"
         r"|chervil|savory", "🌿"),
        (r"spices", "🌶️"),
    ],
    "Fats and Oils": [
        (r"dressing|mayonnaise|sandwich spread|dip", "🥫"),
        (r"olive oil|oil, olive", "🫒"),
        (r"margarine|shortening|lard|tallow|fat", "🧈"),
        (r"oil", "🫗"),
    ],
    "Beverages": [
        (r"juice cocktail", "🧃"),
        (r"beer|ale|lager|malt beverage", "🍺"),
        (r"liqueur|creme de menthe|cocktail|daiquiri|pina colada|tequila sunrise"
         r"|whiskey sour|margarita|martini", "🍸"),
        (r"wine|champagne|sake|sherry|vermouth", "🍷"),
        (r"beverage, distilled|gin|rum|vodka|whiskey|whisky|brandy|tequila"
         r"|bourbon", "🥃"),
        (r"coffee|espresso|cappuccino|latte", "☕"),
        (r"tea|chai", "🍵"),
        (r"milk|soymilk|kefir", "🥛"),
        (r"cocoa|chocolate|malted", "☕"),
        (r"carbonated|soda|cola|tonic|energy drink|sports drink|lemonade", "🥤"),
        (r"water", "💧"),
        (r"juice|nectar|cider", "🧃"),
        (r"beverage|drink|shake", "🥤"),
    ],
    "Meals, Entrees, and Side Dishes": [
        (r"pocket", "🥪"),
    ],
    "Fast Foods": [
        (r"french fried|fries|hash brown", "🍟"),
        (r"burrito", "🌯"),
        (r"whopper|hot 'n juicy|classic (single|double)|big mac|quarter pounder", "🍔"),
        (r"croissan'wich", "🥐"),
        (r"frosty", "🍨"),
    ],
}

CATEGORY_FALLBACK = {
    "Baby Foods": "🍼",
    "Baked Products": "🍞",
    "Beef Products": "🥩",
    "Beverages": "🥤",
    "Breakfast Cereals": "🥣",
    "Cereal Grains and Pasta": "🌾",
    "Dairy and Egg Products": "🥛",
    "Fats and Oils": "🧈",
    "Finfish and Shellfish Products": "🐟",
    "Fruits and Fruit Juices": "🍇",
    "Lamb, Veal, and Game Products": "🥩",
    "Legumes and Legume Products": "🫘",
    "Nut and Seed Products": "🥜",
    "Pork Products": "🥩",
    "Poultry Products": "🍗",
    "Sausages and Luncheon Meats": "🌭",
    "Snacks": "🍿",
    "Soups, Sauces, and Gravies": "🍲",
    "Spices and Herbs": "🌶️",
    "Sweets": "🍬",
    "Vegetables and Vegetable Products": "🥬",
}
DEFAULT_EMOJI = "🍽️"  # meals, fast food, restaurant, American Indian/Alaska Native

BRAND = re.compile(r"\b[A-Z][A-Z'&.\-]*[A-Z]\b")
WITH_PHRASE = re.compile(r"\b(with|without|no)\b.*", re.I)


def compile_rules(rules):
    return [(re.compile(rf"\b(?:{pattern})(?:e?s)?\b", re.I), emoji) for pattern, emoji in rules]


COMPILED_SHARED = compile_rules(SHARED_RULES)
COMPILED_CATEGORY = {category: compile_rules(rules) for category, rules in CATEGORY_RULES.items()}


def rule_emoji(category, name):
    """The emoji of the first rule that matches, or None."""
    for rx, emoji in COMPILED_CATEGORY.get(category, []):
        if rx.search(name):
            return emoji
    for part in name.split(","):
        part = WITH_PHRASE.sub("", BRAND.sub("", part))
        for rx, emoji in COMPILED_SHARED:
            if rx.search(part):
                return emoji
    return None


def read_amounts(food):
    """The food's values for SOURCE_NUTRIENTS, as exact decimals."""
    amounts = {}
    for entry in food["foodNutrients"]:
        nutrient = entry["nutrient"]
        spec = SOURCE_NUTRIENTS.get(nutrient["id"])
        if spec is None or "amount" not in entry:
            continue
        name, unit = spec
        label = f"{food['ndbNumber']} {food['description']}: {nutrient['name']}"
        if nutrient["unitName"] != unit:
            sys.exit(f"{label} is in {nutrient['unitName']}, expected {unit}")
        if name in amounts:
            sys.exit(f"{label} is listed twice")
        # Through str() so 66.27 stays 66.27 instead of its binary neighbour;
        # the two calculated fields would otherwise pick up rounding noise.
        amounts[name] = Decimal(str(entry["amount"]))
    return amounts


def has_implausible_zero_phe(food, amounts):
    if amounts.get("phe") != 0:
        return False
    other_amino_acids = sum(
        1 for entry in food["foodNutrients"]
        if entry["nutrient"]["id"] in OTHER_AMINO_ACIDS and entry.get("amount", 0) > 0
    )
    return (amounts.get("protein", 0) > IMPLAUSIBLE_ZERO_MIN_PROTEIN
            or other_amino_acids >= IMPLAUSIBLE_ZERO_MIN_OTHER_AMINO_ACIDS)


def available_carbs(amounts):
    total, fiber = amounts.get("carbs_total"), amounts.get("fiber")
    if total is None:
        return None
    if fiber is None:
        return total if total == 0 else None
    return total - fiber


def to_number(value):
    """Whole numbers as int, so the files read 109 rather than 109.0."""
    if value is None:
        return None
    return int(value) if value == value.to_integral_value() else float(value)


def main():
    for path in (SOURCE, OUT_JSON):
        if not path.exists():
            sys.exit(f"File not found: {path}")

    with open(SOURCE, encoding="utf-8") as f:
        source = {int(food["ndbNumber"]): food for food in json.load(f)["SRLegacyFoods"]}
    with open(OUT_JSON, encoding="utf-8") as f:
        listed = json.load(f)

    source_amounts = {ndb: read_amounts(food) for ndb, food in source.items()}
    dropped = {ndb: f"{ndb} {food['description']}" for ndb, food in sorted(source.items())
               if has_implausible_zero_phe(food, source_amounts[ndb])}

    items = []
    empty = Counter()
    fallback_emoji = 0
    # In USDA's order, which mostly puts a food's plain form before its variants
    # ("Egg, whole, raw, fresh" before the yolk). Food Search relies on it.
    for entry in sorted(listed, key=lambda entry: entry["id"]):
        label = f"{entry['id']} {entry['en']}"
        if entry["id"] not in source:
            sys.exit(f"Not in the download: {label}")
        if entry["id"] in dropped:
            continue
        amounts = source_amounts[entry["id"]]
        sodium = amounts.get("sodium")
        values = {
            **amounts,
            "carbs": available_carbs(amounts),
            "salt": None if sodium is None else sodium * SODIUM_MG_TO_SALT_G,
        }
        item = {"id": entry["id"], **{locale: entry[locale] for locale in LOCALES}}
        for field in FIELDS:
            item[field] = to_number(values.get(field))
            if item[field] is None:
                if field in REQUIRED:
                    sys.exit(f"No {field} value in the download: {label}")
                empty[field] += 1
        category = source[entry["id"]]["foodCategory"]["description"]
        item["emoji"] = rule_emoji(category, entry["en"])
        if item["emoji"] is None:
            item["emoji"] = CATEGORY_FALLBACK.get(category, DEFAULT_EMOJI)
            fallback_emoji += 1
        items.append(item)

    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=2, separators=(",", ":"))
        f.write("\n")

    with open(OUT_CSV, "w", newline="", encoding="utf-8") as f:
        # The csv module defaults to CRLF, which makes git report every row as
        # trailing whitespace (`git diff --check`).
        writer = csv.DictWriter(f, fieldnames=list(items[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(items)

    # Record exactly which foods were removed, so the drop rule is auditable.
    with open(OUT_DROPPED, "w", encoding="utf-8") as f:
        f.write(f"# Implausible Phe = 0 (protein > {IMPLAUSIBLE_ZERO_MIN_PROTEIN} g or "
                f">= {IMPLAUSIBLE_ZERO_MIN_OTHER_AMINO_ACIDS} other amino acids present): "
                f"{len(dropped)}\n")
        f.write("\n".join(dropped.values()))
        f.write("\n")

    print(f"{len(items)} foods written to {OUT_JSON.name} and {OUT_CSV.name}")
    print("left empty (not determined):",
          ", ".join(f"{field} {empty[field]}" for field in FIELDS if empty[field]) or "nothing")
    print(f"{len(dropped)} foods dropped: implausible Phe = 0 (see {OUT_DROPPED.name})")
    print(f"{fallback_emoji} foods matched no emoji rule and got their category's fallback")

    # Foods the list could still take: they have a Phe value but no translated
    # names yet, so they are reported rather than added.
    listed_ids = {entry["id"] for entry in listed}
    unlisted = [f"{ndb} {food['description']}" for ndb, food in source.items()
                if ndb not in listed_ids and ndb not in dropped
                and "phe" in source_amounts[ndb]]
    if unlisted:
        print(f"{len(unlisted)} foods with a Phe value are in the download but not in the "
              f"list: {'; '.join(unlisted[:5])}{' ...' if len(unlisted) > 5 else ''}")


if __name__ == "__main__":
    main()
