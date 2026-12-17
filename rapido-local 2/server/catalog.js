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

// Business types merchants can pick in /registrations (all map to the 'salons' category for now).
export const BUSINESS_TYPES = [
  { key: 'salon', label: '💇 Salon', category: 'salons' },
  { key: 'spa', label: '💆 Spa & wellness', category: 'salons' },
  { key: 'nails', label: '💅 Nails & beauty', category: 'salons' },
];

// Groups used to organise services on the business page.
export const SERVICE_GROUPS = [
  { name: 'Hair', emoji: '💇' }, { name: 'Men', emoji: '🧔' }, { name: 'Skin', emoji: '✨' },
  { name: 'Waxing', emoji: '🌸' }, { name: 'Nails', emoji: '💅' }, { name: 'Body & massage', emoji: '💆' },
  { name: 'Other', emoji: '⭐' },
];

export const AREAS = ['HSR Layout', 'Koramangala', 'Begur–Koppa Road', 'Bellandur', 'BTM Layout', 'Indiranagar',
  'Jayanagar', 'JP Nagar', 'Whitefield', 'Electronic City', 'Marathahalli', 'Sarjapur Road', 'Other'];

export const APPOINTMENT_RULES = {
  walkin: 'Walk-ins welcome',
  preferred: 'Book before visiting',
  required: 'Appointment only',
};

export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
