import { count, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  businessSettings,
  coupons,
  deliveryZones,
  inventory,
  productCategories,
  productCustomizations,
  products,
  productVariants,
} from './schema.ts';

export const IMG_HERO = '/src/assets/images/hero_masala_chiya_1798616929804.jpg';
export const IMG_MASALA = '/src/assets/images/product_matka_masala_chiya_1798616928135.jpg';
export const IMG_GINGER_LEMON = '/src/assets/images/product_ginger_lemon_tea_1798616929630.jpg';
export const IMG_GREEN_TEA = '/src/assets/images/product_ilam_green_tea_1798616930617.jpg';
export const IMG_COLD_COFFEE = '/src/assets/images/product_cold_coffee_chiya_1798616932223.jpg';
export const IMG_SNACKS = '/src/assets/images/product_bakery_snacks_1798616932117.jpg';

const CATEGORIES_SEED = [
  { name: 'Masala Chiya', nameNe: 'मसाला चिया', slug: 'masala-chiya', description: 'Spiced milk tea with cardamom, ginger, and cloves.', sortOrder: 1 },
  { name: 'Milk Tea', nameNe: 'दूध चिया', slug: 'milk-tea', description: 'Classic everyday milk tea.', sortOrder: 2 },
  { name: 'Special Chiya', nameNe: 'स्पेशल चिया', slug: 'special-chiya', description: 'Matka, Kesar Badam, and Jaggery special teas.', sortOrder: 3 },
  { name: 'Ginger Tea', nameNe: 'अदुवा चिया', slug: 'ginger-tea', description: 'Milk tea with fresh crushed ginger.', sortOrder: 4 },
  { name: 'Lemon Tea', nameNe: 'कागती चिया', slug: 'lemon-tea', description: 'Hot lemon tea with black salt and ginger.', sortOrder: 5 },
  { name: 'Black Tea', nameNe: 'कालो चिया', slug: 'black-tea', description: 'Plain black tea without milk.', sortOrder: 6 },
  { name: 'Green Tea', nameNe: 'ग्रिन टी', slug: 'green-tea', description: 'Light Ilam green tea.', sortOrder: 7 },
  { name: 'Coffee', nameNe: 'कफी', slug: 'coffee', description: 'Hot milk coffee and espresso.', sortOrder: 8 },
  { name: 'Cold Beverages', nameNe: 'चिसो पेय', slug: 'cold-beverages', description: 'Iced tea and cold drinks.', sortOrder: 9 },
  { name: 'Snacks & Bakery', nameNe: 'खाजा र बेकरी', slug: 'snacks-bakery', description: 'Samosas, puffs, biscuits, and bun maska.', sortOrder: 10 },
  { name: 'Combos & Office Packs', nameNe: 'कम्बो र अफिस प्याक', slug: 'combos-office', description: 'Tea and snack combos and office flasks.', sortOrder: 11 },
];

const COMBO_PRODUCTS_SEED = [
  {
    categorySlug: 'combos-office',
    name: 'Morning Chiya & Samosa Combo',
    nameNe: 'बिहानी चिया र समोसा कम्बो',
    slug: 'morning-chiya-samosa-combo',
    description: '2 medium Matka Masala Chiyas with 2 hot potato samosas and mint chutney.',
    descriptionNe: '२ कप तातो मटका मसाला चिया र २ पिस आलु समोसा।',
    imageUrl: IMG_SNACKS,
    basePriceNpr: 195,
    isFeatured: true,
    isBestseller: true,
    isSpecial: true,
    isCustomizable: true,
    isCombo: true,
    bulkMinQty: 5,
    bulkDiscountPercent: 10,
    variants: [
      { label: 'Combo for 2', sizeMl: 400, priceDeltaNpr: 0, isDefault: true },
      { label: 'Family Combo for 4', sizeMl: 800, priceDeltaNpr: 175, isDefault: false },
    ],
  },
  {
    categorySlug: 'combos-office',
    name: 'Birgunj Office 10-Cup Masala Flask',
    nameNe: 'वीरगञ्ज अफिस १०-कप मसाला फ्लास्क',
    slug: 'birgunj-office-10-cup-masala-flask',
    description: 'Hot 2-litre tea flask for 10 cups of Masala Chiya with paper cups, sugar sachets, and jeera biscuits.',
    descriptionNe: '१० कप मसाला चिया, पेपर कप र जिरा बिस्कुटसहित अफिस फ्लास्क।',
    imageUrl: IMG_MASALA,
    basePriceNpr: 520,
    isFeatured: true,
    isBestseller: true,
    isSpecial: true,
    isCustomizable: true,
    isCombo: true,
    bulkMinQty: 2,
    bulkDiscountPercent: 10,
    variants: [
      { label: '10 Cups Flask', sizeMl: 1800, priceDeltaNpr: 0, isDefault: true },
      { label: '20 Cups Meeting Pack', sizeMl: 3600, priceDeltaNpr: 460, isDefault: false },
    ],
  },
  {
    categorySlug: 'combos-office',
    name: 'Afternoon Tea & Bun Maska Box',
    nameNe: 'दिउँसोको चिया र बन मस्का बक्स',
    slug: 'afternoon-tea-bun-maska-box',
    description: '4 Dudh Chiyas, 2 Bun Maskas, and 2 Veg Puffs packed warm.',
    descriptionNe: '४ कप दूध चिया, २ बन मस्का र २ भेज पफको बक्स।',
    imageUrl: IMG_SNACKS,
    basePriceNpr: 360,
    isFeatured: false,
    isBestseller: false,
    isSpecial: true,
    isCustomizable: true,
    isCombo: true,
    bulkMinQty: 3,
    bulkDiscountPercent: 10,
    variants: [
      { label: 'Box for 4', sizeMl: 800, priceDeltaNpr: 0, isDefault: true },
    ],
  },
];

const PRODUCTS_SEED = [
  {
    categorySlug: 'masala-chiya',
    name: 'Siya Signature Matka Masala Chiya',
    nameNe: 'सिया सिग्नेचर मटका मसाला चिया',
    slug: 'siya-signature-matka-masala-chiya',
    description: 'Hot masala tea with cardamom, ginger, cinnamon, and cloves served in a clay matka cup.',
    descriptionNe: 'अदुवा, सुकुमेल, दालचिनी र ल्वाङ हालेको मटका मसाला चिया।',
    imageUrl: IMG_MASALA,
    basePriceNpr: 70,
    isFeatured: true,
    isBestseller: true,
    isSpecial: true,
    isCustomizable: true,
    variants: [
      { label: 'Small', sizeMl: 140, priceDeltaNpr: 0, isDefault: false },
      { label: 'Medium', sizeMl: 200, priceDeltaNpr: 20, isDefault: true },
      { label: 'Large', sizeMl: 280, priceDeltaNpr: 45, isDefault: false },
    ],
  },
  {
    categorySlug: 'masala-chiya',
    name: 'Elaichi Kadak Masala Chiya',
    nameNe: 'सुकुमेल कडक मसाला चिया',
    slug: 'elaichi-kadak-masala-chiya',
    description: 'Strong milk tea with freshly crushed green cardamom.',
    descriptionNe: 'सुकुमेल र कडक चियापत्तीको बाक्लो दूध चिया।',
    imageUrl: IMG_MASALA,
    basePriceNpr: 60,
    isFeatured: true,
    isBestseller: true,
    isSpecial: false,
    isCustomizable: true,
    variants: [
      { label: 'Small', sizeMl: 140, priceDeltaNpr: 0, isDefault: false },
      { label: 'Medium', sizeMl: 200, priceDeltaNpr: 20, isDefault: true },
      { label: 'Large', sizeMl: 280, priceDeltaNpr: 40, isDefault: false },
    ],
  },
  {
    categorySlug: 'milk-tea',
    name: 'Classic Birgunj Dudh Chiya',
    nameNe: 'क्लासिक वीरगञ्ज दूध चिया',
    slug: 'classic-birgunj-dudh-chiya',
    description: 'Regular milk tea made fresh with milk and CTC tea leaves.',
    descriptionNe: 'दैनिक स्वादको बाक्लो दूध चिया।',
    imageUrl: IMG_MASALA,
    basePriceNpr: 45,
    isFeatured: false,
    isBestseller: true,
    isSpecial: false,
    isCustomizable: true,
    variants: [
      { label: 'Small', sizeMl: 140, priceDeltaNpr: 0, isDefault: true },
      { label: 'Medium', sizeMl: 200, priceDeltaNpr: 15, isDefault: false },
      { label: 'Large', sizeMl: 280, priceDeltaNpr: 35, isDefault: false },
    ],
  },
  {
    categorySlug: 'special-chiya',
    name: 'Kesar Badam Royal Chiya',
    nameNe: 'केसर बदाम रोयल चिया',
    slug: 'kesar-badam-royal-chiya',
    description: 'Thick milk tea with saffron and sliced almonds.',
    descriptionNe: 'केसर र बदाम हालेको बाक्लो दूध चिया।',
    imageUrl: IMG_MASALA,
    basePriceNpr: 110,
    isFeatured: true,
    isBestseller: false,
    isSpecial: true,
    isCustomizable: true,
    variants: [
      { label: 'Small', sizeMl: 150, priceDeltaNpr: 0, isDefault: false },
      { label: 'Medium', sizeMl: 210, priceDeltaNpr: 30, isDefault: true },
      { label: 'Large', sizeMl: 280, priceDeltaNpr: 60, isDefault: false },
    ],
  },
  {
    categorySlug: 'special-chiya',
    name: 'Sakkhar (Jaggery) Gud Chiya',
    nameNe: 'सखर (गुँड) चिया',
    slug: 'sakkhar-jaggery-gud-chiya',
    description: 'Milk tea sweetened with natural jaggery, ginger, and fennel seeds.',
    descriptionNe: 'शुद्ध सखर र अदुवा हालेको गुँड चिया।',
    imageUrl: IMG_MASALA,
    basePriceNpr: 65,
    isFeatured: true,
    isBestseller: true,
    isSpecial: true,
    isCustomizable: true,
    variants: [
      { label: 'Small', sizeMl: 140, priceDeltaNpr: 0, isDefault: false },
      { label: 'Medium', sizeMl: 200, priceDeltaNpr: 20, isDefault: true },
      { label: 'Large', sizeMl: 280, priceDeltaNpr: 40, isDefault: false },
    ],
  },
  {
    categorySlug: 'ginger-tea',
    name: 'Aduwa Kadak Ginger Tea',
    nameNe: 'अदुवा कडक चिया',
    slug: 'aduwa-kadak-ginger-tea',
    description: 'Strong milk tea made with freshly crushed ginger.',
    descriptionNe: 'ताजा कुटेको अदुवा हालेको कडक दूध चिया।',
    imageUrl: IMG_MASALA,
    basePriceNpr: 55,
    isFeatured: false,
    isBestseller: true,
    isSpecial: false,
    isCustomizable: true,
    variants: [
      { label: 'Small', sizeMl: 140, priceDeltaNpr: 0, isDefault: false },
      { label: 'Medium', sizeMl: 200, priceDeltaNpr: 15, isDefault: true },
      { label: 'Large', sizeMl: 280, priceDeltaNpr: 35, isDefault: false },
    ],
  },
  {
    categorySlug: 'lemon-tea',
    name: 'Himalayan Ginger Lemon Tea',
    nameNe: 'हिमालयन अदुवा कागती चिया',
    slug: 'himalayan-ginger-lemon-tea',
    description: 'Hot black tea with fresh lemon, ginger, and a pinch of black salt.',
    descriptionNe: 'ताजा कागती, अदुवा र बिरेनुन हालेको कागती चिया।',
    imageUrl: IMG_GINGER_LEMON,
    basePriceNpr: 50,
    isFeatured: true,
    isBestseller: true,
    isSpecial: false,
    isCustomizable: true,
    variants: [
      { label: 'Small', sizeMl: 160, priceDeltaNpr: 0, isDefault: false },
      { label: 'Medium', sizeMl: 220, priceDeltaNpr: 15, isDefault: true },
      { label: 'Large', sizeMl: 300, priceDeltaNpr: 30, isDefault: false },
    ],
  },
  {
    categorySlug: 'black-tea',
    name: 'Ilam Orthodox Black Tea',
    nameNe: 'इलाम अर्थोडक्स कालो चिया',
    slug: 'ilam-orthodox-black-tea',
    description: 'Plain black tea made from Ilam tea leaves.',
    descriptionNe: 'इलामको चियापत्तीबाट बनाइएको कालो चिया।',
    imageUrl: IMG_GINGER_LEMON,
    basePriceNpr: 45,
    isFeatured: false,
    isBestseller: false,
    isSpecial: false,
    isCustomizable: true,
    variants: [
      { label: 'Small', sizeMl: 160, priceDeltaNpr: 0, isDefault: true },
      { label: 'Medium', sizeMl: 220, priceDeltaNpr: 15, isDefault: false },
      { label: 'Large', sizeMl: 300, priceDeltaNpr: 30, isDefault: false },
    ],
  },
  {
    categorySlug: 'green-tea',
    name: 'Organic Ilam Emerald Green Tea',
    nameNe: 'अर्गानिक इलाम ग्रिन टी',
    slug: 'organic-ilam-emerald-green-tea',
    description: 'Light green tea made from Ilam whole leaves.',
    descriptionNe: 'इलामको हल्का अर्गानिक ग्रिन टी।',
    imageUrl: IMG_GREEN_TEA,
    basePriceNpr: 75,
    isFeatured: true,
    isBestseller: false,
    isSpecial: false,
    isCustomizable: true,
    variants: [
      { label: 'Medium', sizeMl: 220, priceDeltaNpr: 0, isDefault: true },
      { label: 'Large', sizeMl: 300, priceDeltaNpr: 25, isDefault: false },
    ],
  },
  {
    categorySlug: 'coffee',
    name: 'Nepali Highland Milk Coffee',
    nameNe: 'नेपाली हाइल्यान्ड दूध कफी',
    slug: 'nepali-highland-milk-coffee',
    description: 'Hot milk coffee made with Nepali Arabica coffee.',
    descriptionNe: 'नेपाली अरेबिका कफी र तातो दूधको कफी।',
    imageUrl: IMG_COLD_COFFEE,
    basePriceNpr: 115,
    isFeatured: false,
    isBestseller: false,
    isSpecial: false,
    isCustomizable: true,
    variants: [
      { label: 'Medium', sizeMl: 200, priceDeltaNpr: 0, isDefault: true },
      { label: 'Large', sizeMl: 280, priceDeltaNpr: 35, isDefault: false },
    ],
  },
  {
    categorySlug: 'cold-beverages',
    name: 'Chilled Iced Masala Chai Latte',
    nameNe: 'आइस्ड मसाला चाई लाट्टे',
    slug: 'chilled-iced-masala-chai-latte',
    description: 'Cold spiced milk tea served over ice.',
    descriptionNe: 'बरफ र मसाला चियाको चिसो लाट्टे।',
    imageUrl: IMG_COLD_COFFEE,
    basePriceNpr: 135,
    isFeatured: true,
    isBestseller: true,
    isSpecial: true,
    isCustomizable: true,
    variants: [
      { label: 'Medium', sizeMl: 280, priceDeltaNpr: 0, isDefault: true },
      { label: 'Large', sizeMl: 380, priceDeltaNpr: 35, isDefault: false },
    ],
  },
  {
    categorySlug: 'cold-beverages',
    name: 'Birgunj Iced Lemon Mint Tea',
    nameNe: 'आइस्ड लेमन मिन्ट टी',
    slug: 'birgunj-iced-lemon-mint-tea',
    description: 'Cold black tea with fresh lemon and mint leaves.',
    descriptionNe: 'पुदिना र कागती हालेको चिसो लेमन टी।',
    imageUrl: IMG_GINGER_LEMON,
    basePriceNpr: 95,
    isFeatured: false,
    isBestseller: false,
    isSpecial: false,
    isCustomizable: true,
    variants: [
      { label: 'Medium', sizeMl: 280, priceDeltaNpr: 0, isDefault: true },
      { label: 'Large', sizeMl: 380, priceDeltaNpr: 30, isDefault: false },
    ],
  },
  {
    categorySlug: 'snacks-bakery',
    name: 'Crispy Aloo Samosa Duo (2 pcs)',
    nameNe: 'तातो आलु समोसा (२ पिस)',
    slug: 'crispy-aloo-samosa-duo',
    description: 'Hot potato samosas (2 pcs) served with mint chutney.',
    descriptionNe: 'तातो आलु समोसा (२ पिस), पुदिना चटनीसहित।',
    imageUrl: IMG_SNACKS,
    basePriceNpr: 70,
    isFeatured: true,
    isBestseller: true,
    isSpecial: false,
    isCustomizable: false,
    variants: [
      { label: 'Regular (2 pcs)', sizeMl: 2, priceDeltaNpr: 0, isDefault: true },
      { label: 'Family Pack (6 pcs)', sizeMl: 6, priceDeltaNpr: 120, isDefault: false },
    ],
  },
  {
    categorySlug: 'snacks-bakery',
    name: 'Flaky Bakery Veg Puff & Jeera Biscuits',
    nameNe: 'बेकरी भेज पफ र जिरा बिस्कुट',
    slug: 'flaky-bakery-veg-puff-jeera-biscuits',
    description: 'Warm veg puff with four butter jeera biscuits.',
    descriptionNe: 'तातो भेज पफ र चार ओटा जिरा बिस्कुट।',
    imageUrl: IMG_SNACKS,
    basePriceNpr: 95,
    isFeatured: false,
    isBestseller: true,
    isSpecial: false,
    isCustomizable: false,
    variants: [
      { label: 'Single Combo', sizeMl: 1, priceDeltaNpr: 0, isDefault: true },
      { label: 'Office Sharing Box', sizeMl: 3, priceDeltaNpr: 165, isDefault: false },
    ],
  },
  {
    categorySlug: 'snacks-bakery',
    name: 'Toasted Bun Maska',
    nameNe: 'बटर बन मस्का',
    slug: 'toasted-bun-maska',
    description: 'Toasted sweet bun with butter.',
    descriptionNe: 'सेकेको नरम बन र बटर।',
    imageUrl: IMG_SNACKS,
    basePriceNpr: 65,
    isFeatured: false,
    isBestseller: false,
    isSpecial: false,
    isCustomizable: false,
    variants: [{ label: 'Regular', sizeMl: 1, priceDeltaNpr: 0, isDefault: true }],
  },
];

const GLOBAL_CUSTOMIZATIONS_SEED = [
  // Sugar
  { groupName: 'sugar', optionLabel: 'No Sugar', optionLabelNe: 'चिनी नभएको', priceDeltaNpr: 0, isDefault: false, sortOrder: 1 },
  { groupName: 'sugar', optionLabel: 'Less Sugar', optionLabelNe: 'कम चिनी', priceDeltaNpr: 0, isDefault: false, sortOrder: 2 },
  { groupName: 'sugar', optionLabel: 'Normal', optionLabelNe: 'सामान्य चिनी', priceDeltaNpr: 0, isDefault: true, sortOrder: 3 },
  { groupName: 'sugar', optionLabel: 'Extra Sugar', optionLabelNe: 'बढी चिनी', priceDeltaNpr: 0, isDefault: false, sortOrder: 4 },
  // Milk
  { groupName: 'milk', optionLabel: 'Normal', optionLabelNe: 'सामान्य दूध', priceDeltaNpr: 0, isDefault: true, sortOrder: 1 },
  { groupName: 'milk', optionLabel: 'Less Milk', optionLabelNe: 'कम दूध', priceDeltaNpr: 0, isDefault: false, sortOrder: 2 },
  { groupName: 'milk', optionLabel: 'Extra Milk', optionLabelNe: 'बढी दूध', priceDeltaNpr: 15, isDefault: false, sortOrder: 3 },
  { groupName: 'milk', optionLabel: 'No Milk', optionLabelNe: 'दूध बिना', priceDeltaNpr: 0, isDefault: false, sortOrder: 4 },
  // Tea Strength
  { groupName: 'strength', optionLabel: 'Light', optionLabelNe: 'हल्का', priceDeltaNpr: 0, isDefault: false, sortOrder: 1 },
  { groupName: 'strength', optionLabel: 'Normal', optionLabelNe: 'सामान्य', priceDeltaNpr: 0, isDefault: true, sortOrder: 2 },
  { groupName: 'strength', optionLabel: 'Strong', optionLabelNe: 'कडक', priceDeltaNpr: 5, isDefault: false, sortOrder: 3 },
  // Ginger
  { groupName: 'ginger', optionLabel: 'No Ginger', optionLabelNe: 'अदुवा नभएको', priceDeltaNpr: 0, isDefault: false, sortOrder: 1 },
  { groupName: 'ginger', optionLabel: 'Normal', optionLabelNe: 'सामान्य अदुवा', priceDeltaNpr: 0, isDefault: true, sortOrder: 2 },
  { groupName: 'ginger', optionLabel: 'Extra Ginger', optionLabelNe: 'बढी अदुवा', priceDeltaNpr: 10, isDefault: false, sortOrder: 3 },
  // Toppings / Extras
  { groupName: 'topping', optionLabel: 'Earthen Kulhad Cup', optionLabelNe: 'माटोको मटका कप', priceDeltaNpr: 15, isDefault: false, sortOrder: 1 },
  { groupName: 'topping', optionLabel: 'Crushed Cardamom', optionLabelNe: 'कुटेको सुकुमेल', priceDeltaNpr: 10, isDefault: false, sortOrder: 2 },
  { groupName: 'topping', optionLabel: 'Himalayan Honey', optionLabelNe: 'हिमाली मह', priceDeltaNpr: 25, isDefault: false, sortOrder: 3 },
  { groupName: 'topping', optionLabel: 'Extra Butter Malai', optionLabelNe: 'ताजा मलाई', priceDeltaNpr: 20, isDefault: false, sortOrder: 4 },
];

const BIRGUNJ_ZONES_SEED = [
  { name: 'Adarsh Nagar', nameNe: 'आदर्श नगर', areaDescription: 'Adarsh Nagar Chowk, Town Hall & Commercial Complex', deliveryChargeNpr: 25, freeDeliveryMinOrderNpr: 350, estimatedMinutes: 18 },
  { name: 'Ghantaghar', nameNe: 'घण्टाघर', areaDescription: 'Ghantaghar Chowk, Link Road & Main Market', deliveryChargeNpr: 25, freeDeliveryMinOrderNpr: 350, estimatedMinutes: 20 },
  { name: 'Maisthan', nameNe: 'माईस्थान', areaDescription: 'Maisthan Mandir Road, Meena Bazaar & Mahavir Sthan', deliveryChargeNpr: 30, freeDeliveryMinOrderNpr: 400, estimatedMinutes: 22 },
  { name: 'Resham Kothi', nameNe: 'रेशम कोठी', areaDescription: 'Resham Kothi, Panitanki East & Residential Lanes', deliveryChargeNpr: 30, freeDeliveryMinOrderNpr: 400, estimatedMinutes: 22 },
  { name: 'Panitanki', nameNe: 'पानीट्याङ्की', areaDescription: 'Panitanki Chowk, Hospital Road & Narayani Area', deliveryChargeNpr: 35, freeDeliveryMinOrderNpr: 450, estimatedMinutes: 25 },
  { name: 'Shreepur', nameNe: 'श्रीपुर', areaDescription: 'Shreepur Chowk, Murli & Tribhuvan Highway Corridor', deliveryChargeNpr: 35, freeDeliveryMinOrderNpr: 450, estimatedMinutes: 25 },
  { name: 'Bus Park & Bypass', nameNe: 'बसपार्क र बाइपास', areaDescription: 'Birgunj Bus Park, Bypass Road & Nagawa', deliveryChargeNpr: 45, freeDeliveryMinOrderNpr: 500, estimatedMinutes: 30 },
  { name: 'Powerhouse Chowk', nameNe: 'पावरहाउस चोक', areaDescription: 'Powerhouse Chowk, Gandak & Industrial Office Belt', deliveryChargeNpr: 50, freeDeliveryMinOrderNpr: 550, estimatedMinutes: 32 },
];

const COUPONS_SEED = [
  {
    code: 'FIRST15',
    description: '15% off on your first Siya Chiya order in Birgunj (up to Rs. 75)',
    discountType: 'PERCENTAGE',
    discountValue: 15,
    minOrderNpr: 150,
    maxDiscountNpr: 75,
    firstOrderOnly: true,
    expiresAt: new Date('2027-12-31T18:15:00Z'),
    usageLimit: 500,
    isActive: true,
  },
  {
    code: 'CHIYA50',
    description: 'Flat Rs. 50 off on office & family tea orders above Rs. 350',
    discountType: 'FIXED',
    discountValue: 50,
    minOrderNpr: 350,
    maxDiscountNpr: 50,
    firstOrderOnly: false,
    expiresAt: new Date('2027-12-31T18:15:00Z'),
    usageLimit: 300,
    isActive: true,
  },
];

const INVENTORY_SEED = [
  { name: 'Ilam & Assam CTC Tea Leaves', category: 'Tea Leaves', unit: 'grams', currentStock: 8500, lowStockThreshold: 1500, unitCostNpr: 0.9, consumptionPerCup: 5, appliesToAllBeverages: true },
  { name: 'Fresh Local Milk', category: 'Dairy', unit: 'ml', currentStock: 24000, lowStockThreshold: 5000, unitCostNpr: 0.11, consumptionPerCup: 110, appliesToAllBeverages: true },
  { name: 'Refined Cane Sugar', category: 'Sweetener', unit: 'grams', currentStock: 12000, lowStockThreshold: 2000, unitCostNpr: 0.11, consumptionPerCup: 10, appliesToAllBeverages: true },
  { name: 'Fresh Crushed Ginger', category: 'Spices', unit: 'grams', currentStock: 3200, lowStockThreshold: 600, unitCostNpr: 0.25, consumptionPerCup: 4, appliesToAllBeverages: false },
  { name: 'Green Cardamom (Elaichi)', category: 'Spices', unit: 'grams', currentStock: 420, lowStockThreshold: 150, unitCostNpr: 3.5, consumptionPerCup: 1, appliesToAllBeverages: false },
  { name: 'Insulated Hot Paper Cups', category: 'Packaging', unit: 'pcs', currentStock: 650, lowStockThreshold: 150, unitCostNpr: 4.5, consumptionPerCup: 1, appliesToAllBeverages: true },
  { name: 'Terracotta Kulhad Matka Cups', category: 'Packaging', unit: 'pcs', currentStock: 140, lowStockThreshold: 100, unitCostNpr: 8.0, consumptionPerCup: 0, appliesToAllBeverages: false },
];

const DEFAULT_SETTINGS: Record<string, string> = {
  business_name: 'Siya Chiya',
  tagline: '',
  shop_address: 'Adarsh Nagar Main Road, Near Town Hall, Birgunj, Parsa, Madhesh Province, Nepal',
  contact_phone: '+977-9801151000',
  whatsapp_number: '9779801151000',
  contact_email: 'hello@siyachiya.com.np',
  opening_hours: 'Daily: 6:00 AM – 9:30 PM (NPT)',
  map_lat: '27.0104',
  map_lng: '84.8770',
  map_confirmed: 'false',
  facebook_url: 'https://facebook.com/siyachiyabirgunj',
  instagram_url: 'https://instagram.com/siyachiyabirgunj',
  promo_banner_text: '',
  promo_banner_active: 'false',
  bank_transfer_details: 'Contact Siya Chiya on phone or WhatsApp for bank transfer details.',
  fonepay_merchant_label: 'Siya Chiya Birgunj',
  sms_enabled: 'false',
  whatsapp_enabled: 'false',
  shop_status: 'OPEN',
  shop_status_message: '',
  busy_extra_minutes: '15',
  loyalty_redeem_max_percent: '25',
  bulk_discount_min_cups: '10',
  bulk_discount_percent: '10',
};

let seedPromise: Promise<void> | null = null;
let hasSeeded = false;

export async function ensureSeeded(): Promise<void> {
  if (hasSeeded) return;
  if (seedPromise) return seedPromise;

  seedPromise = (async () => {
    try {
      const [{ value: catCount }] = await db.select({ value: count() }).from(productCategories);
      if (catCount === 0) {
        const insertedCats = await db
          .insert(productCategories)
          .values(CATEGORIES_SEED)
          .onConflictDoNothing()
          .returning();

        const catMap = new Map<string, number>();
        for (const c of insertedCats) {
          catMap.set(c.slug, c.id);
        }
        if (catMap.size === 0) {
          const existing = await db.select().from(productCategories);
          for (const c of existing) catMap.set(c.slug, c.id);
        }

        for (let i = 0; i < PRODUCTS_SEED.length; i++) {
          const p = PRODUCTS_SEED[i];
          const categoryId = catMap.get(p.categorySlug);
          if (!categoryId) continue;

          const [createdProduct] = await db
            .insert(products)
            .values({
              categoryId,
              name: p.name,
              nameNe: p.nameNe,
              slug: p.slug,
              description: p.description,
              descriptionNe: p.descriptionNe,
              imageUrl: p.imageUrl,
              basePriceNpr: p.basePriceNpr,
              isAvailable: true,
              isFeatured: p.isFeatured,
              isBestseller: p.isBestseller,
              isSpecial: p.isSpecial,
              isCustomizable: p.isCustomizable,
              isSampleData: true,
              sortOrder: i + 1,
            })
            .onConflictDoNothing()
            .returning();

          if (createdProduct && p.variants.length > 0) {
            await db.insert(productVariants).values(
              p.variants.map((v) => ({
                productId: createdProduct.id,
                label: v.label,
                sizeMl: v.sizeMl,
                priceDeltaNpr: v.priceDeltaNpr,
                isDefault: v.isDefault,
                isAvailable: true,
              })),
            );
          }
        }
      }

      const [{ value: custCount }] = await db.select({ value: count() }).from(productCustomizations);
      if (custCount === 0) {
        await db.insert(productCustomizations).values(
          GLOBAL_CUSTOMIZATIONS_SEED.map((c) => ({
            productId: null,
            ...c,
            isAvailable: true,
          })),
        );
      }

      const [{ value: zoneCount }] = await db.select({ value: count() }).from(deliveryZones);
      if (zoneCount === 0) {
        await db.insert(deliveryZones).values(BIRGUNJ_ZONES_SEED).onConflictDoNothing();
      }

      const [{ value: couponCount }] = await db.select({ value: count() }).from(coupons);
      if (couponCount === 0) {
        await db.insert(coupons).values(COUPONS_SEED).onConflictDoNothing();
      }

      const [{ value: invCount }] = await db.select({ value: count() }).from(inventory);
      if (invCount === 0) {
        await db.insert(inventory).values(INVENTORY_SEED).onConflictDoNothing();
      }

      const existingSettings = await db.select().from(businessSettings);
      const existingKeys = new Set(existingSettings.map((s) => s.key));
      const missingSettings = Object.entries(DEFAULT_SETTINGS)
        .filter(([k]) => !existingKeys.has(k))
        .map(([key, value]) => ({ key, value }));
      if (missingSettings.length > 0) {
        await db.insert(businessSettings).values(missingSettings).onConflictDoNothing();
      }

      // Ensure Combos & Office Packs category & products exist even on already-seeded DBs
      let [comboCat] = await db
        .select()
        .from(productCategories)
        .where(eq(productCategories.slug, 'combos-office'));
      if (!comboCat) {
        const [insertedComboCat] = await db
          .insert(productCategories)
          .values({
            name: 'Combos & Office Packs',
            nameNe: 'कम्बो र अफिस प्याक',
            slug: 'combos-office',
            description: 'Value tea & snack combos plus insulated office flasks for Birgunj teams and meetings.',
            sortOrder: 11,
            isActive: true,
          })
          .onConflictDoNothing()
          .returning();
        comboCat = insertedComboCat;
      }
      if (comboCat) {
        for (let i = 0; i < COMBO_PRODUCTS_SEED.length; i++) {
          const cp = COMBO_PRODUCTS_SEED[i];
          const existingProd = await db.select({ id: products.id }).from(products).where(eq(products.slug, cp.slug));
          if (existingProd.length === 0) {
            const [createdCombo] = await db
              .insert(products)
              .values({
                categoryId: comboCat.id,
                name: cp.name,
                nameNe: cp.nameNe,
                slug: cp.slug,
                description: cp.description,
                descriptionNe: cp.descriptionNe,
                imageUrl: cp.imageUrl,
                basePriceNpr: cp.basePriceNpr,
                isAvailable: true,
                isFeatured: cp.isFeatured,
                isBestseller: cp.isBestseller,
                isSpecial: cp.isSpecial,
                isCustomizable: cp.isCustomizable,
                isCombo: cp.isCombo,
                bulkMinQty: cp.bulkMinQty,
                bulkDiscountPercent: cp.bulkDiscountPercent,
                isSampleData: true,
                sortOrder: 30 + i,
              })
              .onConflictDoNothing()
              .returning();
            if (createdCombo && cp.variants.length > 0) {
              await db.insert(productVariants).values(
                cp.variants.map((v) => ({
                  productId: createdCombo.id,
                  label: v.label,
                  sizeMl: v.sizeMl,
                  priceDeltaNpr: v.priceDeltaNpr,
                  isDefault: v.isDefault,
                  isAvailable: true,
                })),
              );
            }
          }
        }
      }

      hasSeeded = true;
    } catch (error) {
      seedPromise = null;
      console.error('Database seed error:', error);
      throw error;
    }
  })();

  return seedPromise;
}

export async function getSettingsMap(): Promise<Record<string, string>> {
  const rows = await db.select().from(businessSettings);
  const result: Record<string, string> = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    result[row.key] = row.value;
  }
  return result;
}

export async function upsertSetting(key: string, value: string): Promise<void> {
  const existing = await db.select().from(businessSettings).where(eq(businessSettings.key, key));
  if (existing.length > 0) {
    await db
      .update(businessSettings)
      .set({ value, updatedAt: new Date() })
      .where(eq(businessSettings.key, key));
  } else {
    await db.insert(businessSettings).values({ key, value });
  }
}
