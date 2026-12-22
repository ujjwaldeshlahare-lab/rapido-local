// Smart sort for service lists – used by merchant registration and admin.
// 1) parseList(): reads pasted lines like "Hair spa, 1999, 20%" (name, price, optional discount).
// 2) classify(): puts each item into a category (group) and sub-category (section) from its name.
// Plain keyword rules, so it is instant, free and works offline. Anything it can't place goes to
// the business type's default group, and the merchant or admin can move it.

const norm = s => ' ' + String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9%+]+/g, ' ').trim() + ' ';
const has = (n, re) => re.test(n);

// ---------- salons, spas, nails ----------
const KIDS = /\b(kid|kids|child|children|baby|toddler|infant|junior|boys? below|girls? below|below \d+)\b/;
const MEN = /\b(men|mens|man|gents|gent|male|gentlemen)\b/;
const WOMEN = /\b(women|womens|woman|ladies|lady|female|girls)\b/;

const SALON_RULES = [
  [/\b(package|packages|combo|combos|membership|bundle|offer pack)\b/, 'Packages', 'Packages'],
  [/\b(body polish|body scrub|scrub|polishing|body wrap|wrap)\b/, 'Body & massage', 'Body polish & scrub'],
  [/\b(beard|shave|shaving|moustache|mustache)\b/, 'Men', 'Beard & shave'],
  [/\b(hair ?cut|haircut|hair cutting|trim|trimming|fringe|bangs|crew cut|fade|buzz cut|cut and style)\b/, 'Hair', 'Haircut'],
  [/\b(nail|nails|gel polish|gel colou?r|french tips?|french colou?r|acrylic)\b/, 'Nails', 'Nail art & extensions'],
  [/\b(colou?r|colou?ring|highlights?|balayage|ombre|root touch|global|henna|mehendi|streaks?|lowlights|foilyage|ammonia)\b/, 'Hair', 'Hair colour'],
  [/\b(keratin|smoothening|smoothing|rebonding|rebond|botox|straightening|perm|perming|nanoplastia|kerasmooth|olaplex|hair spa|scalp|dandruff|hair treatment|hair fall|protein|hydration|detox|frizz|repair|plex|restore|deep conditioning)\b/, 'Hair', 'Hair treatments'],
  [/\b(blow ?dry|blowout|blow out|ironing|curls?|curling|tongs?|tonging|styling|updo|bun|braid|braids|crimp|crimping|hairdo)\b/, 'Hair', 'Styling'],
  [/\b(hair wash|shampoo|conditioning|wash)\b/, 'Hair', 'Wash & conditioning'],
  [/\b(extension|extensions)\b/, null, null], // decided below (hair vs nail)
  [/\b(manicure|mani)\b/, 'Nails', 'Manicure'],
  [/\b(pedicure|pedi)\b/, 'Nails', 'Pedicure'],
  [/\b(nails?|gel polish|acrylic|nail art|french tips?|polish|cut file)\b/, 'Nails', 'Nail art & extensions'],
  [/\b(rica|wax|waxing|brazilian|bikini)\b/, 'Waxing', 'Waxing'],
  [/\b(thread|threading|eyebrows?|upper lip|forehead|chin|side locks)\b/, 'Waxing', 'Threading'],
  [/\b(facial|facials|hydrafacial|hydra facial|o3|cleanup|clean up|clean-up)\b/, 'Skin', null],
  [/\b(de ?tan|detan|bleach|bleaching|peel|peeling|face pack|face mask|skin|glow|acne|pigmentation|microdermabrasion|dermaplaning|under eye|lightening|egf|hydroxy|anti ageing|anti aging)\b/, 'Skin', null],
  [/\b(bridal|bride|engagement|reception|sangeet)\b/, 'Makeup', 'Bridal'],
  [/\b(make ?up|makeup|saree draping|draping|party look|hd makeup|airbrush)\b/, 'Makeup', 'Makeup'],
  [/\b(massage|reflexology|swedish|deep tissue|aroma|aromatherapy|potli|thai|balinese|shiatsu|head massage|foot massage|back massage)\b/, 'Body & massage', 'Massage'],
  [/\b(spa|steam|sauna|jacuzzi)\b/, 'Body & massage', 'Spa'],
  [/\b(hair|hairstyle|hairstyling|champi|head oil)\b/, 'Hair', 'Hair'],
  // body areas on their own ("Full arms", "Underarms") are almost always waxing
  [/\b(underarms?|arms?|legs?|back|stomach|full body|lower lip|nose|full face|bikini line|elbow|knee)\b/, 'Waxing', 'Waxing'],
];
function skinSection(n) {
  if (has(n, /\b(facial|facials|hydrafacial|hydra facial|o3)\b/)) return 'Facials';
  if (has(n, /\b(cleanup|clean up|clean-up)\b/)) return 'Clean-up';
  if (has(n, /\b(de ?tan|detan|bleach|bleaching)\b/)) return 'Bleach & de-tan';
  if (has(n, /\b(peel|peeling|microdermabrasion|dermaplaning)\b/)) return 'Peels';
  return 'Skin care';
}
function salon(n) {
  let group = null, section = null;
  for (const [re, g, s] of SALON_RULES) {
    if (!re.test(n)) continue;
    if (g === null) { // extension: hair or nails?
      if (has(n, /\b(nail|nails|gel|acrylic)\b/)) { group = 'Nails'; section = 'Nail art & extensions'; }
      else { group = 'Hair'; section = 'Hair treatments'; }
    } else { group = g; section = s || (g === 'Skin' ? skinSection(n) : g); }
    break;
  }
  // Audience: kids and men get their own category; women's hair work goes under Women.
  if (has(n, KIDS)) return { group: 'Kids', section: !section || group === 'Packages' ? 'Kids' : section === 'Hair' ? 'Haircut' : section };
  if (has(n, MEN) && group !== 'Makeup') return { group: 'Men', section: !section || section === 'Hair' ? 'Grooming' : section };
  if (has(n, WOMEN) && (group === 'Hair' || !group)) return { group: 'Women', section: section || 'Services' };
  return group ? { group, section } : null;
}

// ---------- other business types ----------
const RULES = {
  food: [
    [/\b(coffee|latte|cappuccino|espresso|americano|mocha|macchiato|flat white|cold brew|frappe|affogato|cortado)\b/, 'Coffee'],
    [/\b(tea|chai|matcha|green tea|iced tea|kahwa)\b/, 'Tea'],
    [/\b(shake|shakes|milkshake|smoothie|smoothies|thick shake)\b/, 'Shakes & smoothies'],
    [/\b(juice|juices|lemonade|mojito|mocktail|mocktails|soda|cooler|lime|nimbu|cola|water)\b/, 'Juices & coolers'],
    [/\b(cake|cakes|brownie|brownies|ice cream|gelato|sundae|waffle|waffles|pancake|pastry|pastries|cookie|cookies|dessert|desserts|cheesecake|tiramisu|donut|doughnut|muffin|kulfi|gulab|rasmalai)\b/, 'Desserts'],
    [/\b(breakfast|eggs?|omelette|omelet|toast|poha|upma|idli|dosa|paratha|croissant|granola|oats)\b/, 'Breakfast'],
    [/\b(burger|burgers|sandwich|sandwiches|wrap|wraps|sub|panini|roll|rolls|frankie)\b/, 'Burgers & sandwiches'],
    [/\b(pizza|pizzas|pasta|spaghetti|penne|lasagna|lasagne|risotto)\b/, 'Pizza & pasta'],
    [/\b(fries|nachos|wings|starter|starters|snack|snacks|momos?|tikka|kebab|kebabs|pakoda|pakora|samosa|garlic bread|appetizer)\b/, 'Starters & snacks'],
    [/\b(biryani|rice|noodles|curry|thali|meal|meals|dal|paneer|chicken|mutton|fish|bowl|combo)\b/, 'Mains'],
  ],
  fitness: [
    [/\b(personal training|personal trainer|pt|one on one|1 on 1)\b/, 'Memberships', 'Personal training'],
    [/\b(day pass|trial|drop in|drop-in|single session|1 day)\b/, 'Memberships', 'Day passes'],
    [/\b(yoga|zumba|pilates|crossfit|hiit|dance|aerobics|kickboxing|boxing|mma|spin|cycling|class|classes|batch|bootcamp)\b/, 'Classes', 'Group classes'],
    [/\b(month|months|monthly|quarter|quarterly|half yearly|6 months|annual|year|yearly|membership|plan)\b/, 'Memberships', 'Memberships'],
  ],
  gaming: [
    [/\b(ps5|ps4|playstation|xbox|console|vr|virtual reality|pc gaming|gaming pc|simulator)\b/, 'Services', 'Console, PC & VR'],
    [/\b(bowling|lane)\b/, 'Services', 'Bowling'],
    [/\b(pool|snooker|billiards?)\b/, 'Services', 'Pool & snooker'],
    [/\b(go kart|go-kart|karting|kart)\b/, 'Services', 'Go-karting'],
    [/\b(arcade|token|tokens|game card|recharge)\b/, 'Services', 'Arcade'],
    [/\b(laser tag|escape room|trampoline)\b/, 'Services', 'Activities'],
    [/\b(package|combo|party|birthday)\b/, 'Packages', 'Packages'],
  ],
  pets: [
    [/\b(bath|groom|grooming|haircut|trim|nail|ear|teeth|spa|de shedding|deshedding|tick|flea)\b/, 'Services', 'Grooming'],
    [/\b(boarding|daycare|day care|stay)\b/, 'Services', 'Boarding & daycare'],
    [/\b(training|trainer|obedience)\b/, 'Services', 'Training'],
    [/\b(food|treats?|toy|toys|leash|collar|bed|shampoo)\b/, 'Products', 'Pet supplies'],
  ],
  eyewear: [
    [/\b(eye test|eye check|eye exam|checkup|check up)\b/, 'Services', 'Eye tests'],
    [/\b(sunglass|sunglasses|shades)\b/, 'Products', 'Sunglasses'],
    [/\b(lens|lenses|contact|contacts|progressive|bifocal|blue cut|anti glare)\b/, 'Products', 'Lenses'],
    [/\b(frame|frames|spectacle|spectacles|glasses|eyeglasses)\b/, 'Products', 'Frames'],
  ],
  footwear: [
    [/\b(repair|resole|polish|cleaning|clean)\b/, 'Services', 'Repairs & care'],
    [/\b(sneaker|sneakers|running|sports|trainers)\b/, 'Products', 'Sneakers'],
    [/\b(sandal|sandals|slipper|slippers|flip flop|slides|chappal)\b/, 'Products', 'Sandals & slippers'],
    [/\b(formal|oxford|derby|loafer|loafers|brogue)\b/, 'Products', 'Formal'],
    [/\b(heel|heels|flats|wedges|bellies|juttis?|kolhapuri)\b/, 'Products', "Women's"],
  ],
  fashion: [
    [/\b(saree|sari|kurta|kurti|lehenga|salwar|dupatta|sherwani|ethnic|anarkali)\b/, 'Products', 'Ethnic wear'],
    [/\b(dress|dresses|gown|jumpsuit)\b/, 'Products', 'Dresses'],
    [/\b(shirt|shirts|t shirt|tshirt|tee|top|tops|blouse|hoodie|sweater|jacket|blazer)\b/, 'Products', 'Tops & jackets'],
    [/\b(jeans|trousers|pants|chinos|shorts|skirt|skirts|joggers|leggings)\b/, 'Products', 'Bottoms'],
    [/\b(alteration|alterations|stitching|tailoring)\b/, 'Services', 'Tailoring'],
    [/\b(bag|bags|belt|belts|wallet|cap|scarf|accessories)\b/, 'Products', 'Accessories'],
  ],
  jewellery: [
    [/\b(ring|rings)\b/, 'Products', 'Rings'],
    [/\b(earring|earrings|studs|jhumka|jhumkas|hoops)\b/, 'Products', 'Earrings'],
    [/\b(necklace|necklaces|chain|chains|pendant|pendants|mangalsutra)\b/, 'Products', 'Necklaces & chains'],
    [/\b(bracelet|bracelets|bangle|bangles|kada|anklet|anklets)\b/, 'Products', 'Bracelets & bangles'],
    [/\b(repair|polish|cleaning|resize|resizing)\b/, 'Services', 'Repairs & care'],
  ],
  education: [
    [/\b(workshop|workshops|masterclass|bootcamp)\b/, 'Classes', 'Workshops'],
    [/\b(event|events|meetup|talk|show|screening)\b/, 'Classes', 'Events'],
    [/\b(course|courses|batch|month|months|term|program|programme)\b/, 'Classes', 'Courses'],
    [/\b(trial|demo)\b/, 'Classes', 'Trial classes'],
  ],
  health: [
    [/\b(full body|package|packages|checkup|check up|health check)\b/, 'Services', 'Health packages'],
    [/\b(blood|cbc|thyroid|sugar|hba1c|lipid|vitamin|test|tests|panel)\b/, 'Services', 'Lab tests'],
    [/\b(x ray|xray|ultrasound|scan|mri|ct|ecg|echo)\b/, 'Services', 'Scans'],
    [/\b(consult|consultation|doctor|physio|physiotherapy|dental|dentist)\b/, 'Services', 'Consultations'],
  ],
};
const DEFAULT_GROUP = { salons: 'Services', spas: 'Body & massage', food: 'Food & drinks', fitness: 'Memberships', gaming: 'Services', pets: 'Services', eyewear: 'Products', footwear: 'Products', fashion: 'Products', jewellery: 'Products', education: 'Classes', health: 'Services' };

/** Category (group) and sub-category (section) for one item, from its name and the business category. */
export function classify(name, category = 'salons') {
  const n = norm(name);
  if (category === 'salons' || category === 'spas') {
    const r = salon(n);
    return r || { group: 'Services', section: '' };
  }
  for (const rule of RULES[category] || []) {
    if (!rule[0].test(n)) continue;
    return rule.length === 2 ? { group: DEFAULT_GROUP[category] || 'Services', section: rule[1] } : { group: rule[1], section: rule[2] };
  }
  return { group: DEFAULT_GROUP[category] || 'Services', section: '' };
}

/** Categories that make sense for a business category, in menu order. */
export function groupsFor(category, all) {
  const want = category === 'spas'
    ? ['Body & massage', 'Skin', 'Packages', 'Hair', 'Women', 'Men', 'Waxing', 'Nails', 'Makeup', 'Services', 'Other']
    : category === 'salons'
    ? ['Hair', 'Women', 'Men', 'Kids', 'Skin', 'Waxing', 'Nails', 'Makeup', 'Body & massage', 'Packages', 'Services', 'Other']
    : [...new Set([DEFAULT_GROUP[category] || 'Services', ...(RULES[category] || []).filter(r => r.length === 3).map(r => r[1]), 'Packages', 'Other'])];
  return all ? all.filter(g => want.includes(g.name)).sort((a, b) => want.indexOf(a.name) - want.indexOf(b.name)) : want;
}

/**
 * Reads a pasted list. One item per line: name, price and an optional discount –
 * "Hair spa, 1999, 20%", "Hair spa 1999 20", "Hair spa – ₹1,999 – 20% off", or columns pasted from Excel.
 * A line with no price that ends in ":" (e.g. "Hair:") is a heading; items under it go into that sub-category.
 * Returns { items: [{name, price, discount, onwards, heading}], skipped: [lines] }.
 */
export function parseList(text) {
  const items = [], skipped = [];
  let heading = '';
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-•*·▪︎]|\d+[.)])\s+/, '').trim();
    if (!line) continue;
    if (/^[^\d₹]{2,40}:$/.test(line) || /^#\s*\S/.test(line)) { heading = line.replace(/[:#]/g, '').trim(); continue; }
    let rest = line, discount = null, onwards = false;
    // discount at the end: "20%", "20% off", "(20%)", or a last small number after the price
    let m = rest.match(/[\s,|\t–-]*\(?\s*(\d{1,2})\s*%\s*(?:off)?\s*\)?\s*$/i);
    if (m) { discount = Number(m[1]); rest = rest.slice(0, m.index); }
    if (/\b(onwards|on wards|and above|\+)\s*$/i.test(rest)) { onwards = true; rest = rest.replace(/\s*(onwards|on wards|and above|\+)\s*$/i, ''); }
    m = rest.match(/^(.*?\S)[\s,|\t:–-]*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)\s*(?:\/-|rs\.?)?\s*(?:onwards|\+)?(?:[\s,|\t–-]+(\d{1,2}))?\s*$/i);
    if (!m) { skipped.push(raw.trim()); continue; }
    const price = Math.round(Number(m[2].replace(/,/g, '')));
    if (m[3] !== undefined && discount === null) discount = Number(m[3]);
    const name = m[1].replace(/[\s,|\t:–-]+$/, '').trim();
    if (!name || !price) { skipped.push(raw.trim()); continue; }
    items.push({ name, price, discount: discount && discount > 0 && discount <= 90 ? discount : null, onwards, heading });
  }
  return { items, skipped };
}

/** classify() for a parsed item: a heading like "Men:" or "Hair colour:" steers the category. */
export function classifyItem(it, category) {
  if (!it.heading) return classify(it.name, category);
  const both = classify(it.heading + ' ' + it.name, category);
  const generic = !both.section || ['Grooming', 'Services', 'Hair', 'Kids', 'Packages'].includes(both.section);
  return { group: both.group, section: generic ? properCaseLite(it.heading) : both.section };
}
const properCaseLite = s => String(s || '').replace(/\b([a-z])/g, c => c.toUpperCase());
