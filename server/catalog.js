// Fixed lists shared by the API and the front end (served via /api/meta).

export const CATEGORIES = [
  { key: 'salons', name: 'Salons & spas', vibe: 'glow-up mode', emoji: '✨', chip: '💇' },
  { key: 'education', name: 'Education & events', vibe: 'learn something new', emoji: '🧠', chip: '🎓' },
  { key: 'fitness', name: 'Fitness', vibe: 'sweat it out', emoji: '💪', chip: '💪' },
  { key: 'fashion', name: 'Fashion & apparel', vibe: 'retail therapy', emoji: '👕', chip: '👕' },
  { key: 'food', name: 'Food & cafés', vibe: 'hungry fr', emoji: '🍜', chip: '☕' },
  { key: 'eyewear', name: 'Eyewear & optical', vibe: 'new specs', emoji: '👓', chip: '👓' },
  { key: 'footwear', name: 'Footwear', vibe: 'fresh kicks', emoji: '👟', chip: '👟' },
  { key: 'pets', name: 'Pet grooming', vibe: 'pamper the pet', emoji: '🐾', chip: '🐾' },
  { key: 'jewellery', name: 'Jewellery & accessories', vibe: 'add some shine', emoji: '💍', chip: '💍' },
  { key: 'gaming', name: 'Gaming & arcades', vibe: 'bored at home', emoji: '🎮', chip: '🎮' },
  { key: 'health', name: 'Healthcare & diagnostics', vibe: 'health check', emoji: '🩺', chip: '🩺' },
];
export const CATEGORY_KEYS = CATEGORIES.map(c => c.key);

// Business types merchants can pick in /registrations; each maps to a customer category.
export const BUSINESS_TYPES = [
  { key: 'salon', label: '💇 Salon', category: 'salons', group: 'Services' },
  { key: 'spa', label: '💆 Spa & wellness', category: 'salons', group: 'Services' },
  { key: 'nails', label: '💅 Nails & beauty', category: 'salons', group: 'Services' },
  { key: 'cafe', label: '☕ Café / restaurant', category: 'food', group: 'Food & drinks' },
  { key: 'gym', label: '💪 Gym / fitness studio', category: 'fitness', group: 'Memberships' },
  { key: 'fashion', label: '👕 Clothing & fashion', category: 'fashion', group: 'Products' },
  { key: 'footwear', label: '👟 Footwear', category: 'footwear', group: 'Products' },
  { key: 'eyewear', label: '👓 Eyewear / optical', category: 'eyewear', group: 'Products' },
  { key: 'jewellery', label: '💍 Jewellery & accessories', category: 'jewellery', group: 'Products' },
  { key: 'pets', label: '🐾 Pet grooming / pet store', category: 'pets', group: 'Services' },
  { key: 'gaming', label: '🎮 Gaming / arcade', category: 'gaming', group: 'Services' },
  { key: 'health', label: '🩺 Clinic / diagnostics', category: 'health', group: 'Services' },
  { key: 'classes', label: '🎓 Classes / coaching / events', category: 'education', group: 'Classes' },
];
// Types where "who do you serve" (unisex / men / women) matters.
export const GENDERED_TYPES = ['salon', 'spa', 'nails', 'gym'];

// Groups used to organise services on the business page.
export const SERVICE_GROUPS = [
  { name: 'Hair', emoji: '💇' }, { name: 'Women', emoji: '👩' }, { name: 'Men', emoji: '🧔' }, { name: 'Kids', emoji: '🧒' },
  { name: 'Skin', emoji: '✨' }, { name: 'Waxing', emoji: '🌸' }, { name: 'Nails', emoji: '💅' }, { name: 'Makeup', emoji: '💄' },
  { name: 'Body & massage', emoji: '💆' }, { name: 'Packages', emoji: '🎁' },
  { name: 'Services', emoji: '🛠️' }, { name: 'Food & drinks', emoji: '🍽️' }, { name: 'Memberships', emoji: '🎟️' },
  { name: 'Classes', emoji: '🎓' }, { name: 'Products', emoji: '🛍️' },
  { name: 'Other', emoji: '⭐' },
];

export const AREAS = ['HSR Layout', 'Koramangala', 'Begur–Koppa Road', 'Bellandur', 'BTM Layout', 'Indiranagar',
  'Jayanagar', 'JP Nagar', 'Whitefield', 'Electronic City', 'Marathahalli', 'Sarjapur Road', 'Other'];

// Approximate centre of each area – used to name the customer's area from their location.
export const AREA_COORDS = {
  'HSR Layout': [12.9116, 77.6474], 'Koramangala': [12.9352, 77.6245], 'Begur–Koppa Road': [12.8762, 77.6260],
  'Bellandur': [12.9304, 77.6784], 'BTM Layout': [12.9166, 77.6101], 'Indiranagar': [12.9784, 77.6408],
  'Jayanagar': [12.9299, 77.5826], 'JP Nagar': [12.9063, 77.5857], 'Whitefield': [12.9698, 77.7500],
  'Electronic City': [12.8452, 77.6602], 'Marathahalli': [12.9569, 77.7011], 'Sarjapur Road': [12.9010, 77.6870],
};

export const APPOINTMENT_RULES = {
  walkin: 'Walk-ins welcome',
  preferred: 'Book before visiting',
  required: 'Appointment only',
};

export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
