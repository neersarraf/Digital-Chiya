import type { Language } from '../types';

const DICTIONARY: Record<string, { en: string; ne: string }> = {
  tagline: {
    en: 'Every Sip, A Little Happiness.',
    ne: 'हरेक चुस्कीमा सानो खुसी।',
  },
  heroHeadline: {
    en: 'Your Favourite Chiya, Delivered Fresh!',
    ne: 'तपाईंको मनपर्ने ताजा चिया, सिधै घरदैलोमा!',
  },
  heroSub: {
    en: 'Slow-simmered Nepali Masala Chiya, Ilam green teas, chilled lattes, and warm bakery snacks — brewed to your taste and delivered piping hot across Birgunj, Parsa.',
    ne: 'ताजा अदुवा, सुकुमेल र इलामको चियापत्तीले बनाइएको स्वादिलो चिया र बेकरी खाजा अब वीरगञ्जभरि तातो-तातो डेलिभरी।',
  },
  orderNow: {
    en: 'Order Now',
    ne: 'अहिले अर्डर गर्नुहोस्',
  },
  exploreMenu: {
    en: 'Explore Full Menu',
    ne: 'पूरा मेनु हेर्नुहोस्',
  },
  combosAndOffice: {
    en: 'Combos & Office Packs',
    ne: 'कम्बो र अफिस प्याक',
  },
  bulkHint: {
    en: '10% off 10+ cups for Birgunj offices & meetings',
    ne: 'वीरगञ्ज अफिस र बैठकका लागि १०+ कपमा १०% छुट',
  },
  navHome: { en: 'Home', ne: 'गृहपृष्ठ' },
  navMenu: { en: 'Menu', ne: 'मेनु' },
  navTrack: { en: 'Track Order', ne: 'अर्डर ट्र्याक' },
  navContact: { en: 'Contact', ne: 'सम्पर्क' },
  navAccount: { en: 'Account', ne: 'खाता' },
  orderBag: { en: 'Bag', ne: 'झोला' },
  featuredTitle: { en: 'Featured Brews', ne: 'विशेष चियाहरू' },
  bestsellersTitle: { en: 'Birgunj Bestsellers', ne: 'वीरगञ्जका सर्वाधिक रुचाइएका' },
  whyChooseTitle: { en: 'Why Birgunj Chooses Siya Chiya', ne: 'सिया चिया नै किन रोज्ने?' },
  deliveryZonesTitle: { en: 'Birgunj Delivery Zones & Timing', ne: 'वीरगञ्ज डेलिभरी क्षेत्र र समय' },
  customizeAdd: { en: 'Customize & Add', ne: 'छान्नुहोस् र थप्नुहोस्' },
  quickAdd: { en: 'Add to Bag', ne: 'थप्नुहोस्' },
  outOfStock: { en: 'Currently Unavailable', ne: 'हाल उपलब्ध छैन' },
  proceedCheckout: { en: 'Proceed to Checkout', ne: 'चेकआउटमा जानुहोस्' },
  continueShopping: { en: 'Continue Browsing', ne: 'मेनुमा फर्कनुहोस्' },
  placeOrder: { en: 'Confirm & Place Order', ne: 'अर्डर पक्का गर्नुहोस्' },
  menuTitle: { en: 'Tea, Coffee & Bakery Menu', ne: 'चिया, कफी र बेकरी मेनु' },
  menuSubtitle: { en: 'Siya Chiya Birgunj · All Prices in NPR', ne: 'सिया चिया वीरगञ्ज · सबै मूल्य नेपाली रुपैयाँमा' },
  searchPlaceholder: {
    en: 'Search Masala Chiya, Ginger, Combos, Samosa...',
    ne: 'मसाला चिया, अदुवा, कम्बो वा समोसा खोज्नुहोस्...',
  },
  allCategories: { en: 'All Categories', ne: 'सबै श्रेणीहरू' },
  allItems: { en: 'All Items', ne: 'सबै परिकार' },
  bestsellers: { en: 'Bestsellers', ne: 'लोकप्रिय' },
  featured: { en: 'Featured', ne: 'विशेष' },
  specials: { en: 'Specials', ne: 'खास परिकार' },
  favourites: { en: 'Favourites', ne: 'मनपरेका' },
  yourBagTitle: { en: 'Your Tea Bag', ne: 'तपाईंको चिया झोला' },
  bagEmptyTitle: { en: 'Your bag is empty', ne: 'तपाईंको झोला खाली छ' },
  subtotal: { en: 'Subtotal', ne: 'उप-जम्मा' },
  bulkDiscount: { en: 'Bulk / Office Discount', ne: 'थोक / अफिस छुट' },
  couponDiscount: { en: 'Coupon Discount', ne: 'कुपन छुट' },
  loyaltyDiscount: { en: 'Loyalty Points Discount', ne: 'लोयल्टी पोइन्ट छुट' },
  deliveryCharge: { en: 'Delivery Charge', ne: 'डेलिभरी शुल्क' },
  free: { en: 'Free', ne: 'निःशुल्क' },
  grandTotal: { en: 'Grand Total', ne: 'कुल जम्मा' },
  checkoutTitle: { en: 'Checkout & Birgunj Delivery Details', ne: 'चेकआउट र वीरगञ्ज डेलिभरी विवरण' },
  deliveryAddressHeading: { en: '1. Delivery Address (Birgunj, Parsa)', ne: '१. डेलिभरी ठेगाना (वीरगञ्ज, पर्सा)' },
  deliveryTimingHeading: { en: '2. Delivery Timing', ne: '२. डेलिभरी समय' },
  deliverNow: { en: 'Deliver Now', ne: 'अहिले डेलिभरी गर्नुहोस्' },
  scheduleLater: { en: 'Schedule a Time Slot', ne: 'समय स्लट छान्नुहोस्' },
  scheduledSlot: { en: 'Scheduled Slot', ne: 'तोकिएको समय' },
  paymentHeading: { en: '3. Payment Method (Nepal)', ne: '३. भुक्तानी विधि (नेपाल)' },
  redeemLoyaltyHeading: { en: 'Redeem Loyalty Points', ne: 'लोयल्टी पोइन्ट प्रयोग गर्नुहोस्' },
  orderSummary: { en: 'Order Summary', ne: 'अर्डर सारांश' },
  backToMenu: { en: 'Back to Menu', ne: 'मेनुमा फर्कनुहोस्' },
  trackHeading: { en: 'Track Your Siya Chiya Order', ne: 'तपाईंको सिया चिया अर्डर ट्र्याक गर्नुहोस्' },
  trackSub: { en: 'Real-Time Birgunj Order Status', ne: 'लाइभ वीरगञ्ज अर्डर स्थिति' },
  trackButton: { en: 'Track Order', ne: 'अर्डर खोज्नुहोस्' },
  enableLiveAlerts: { en: 'Enable Live Alerts', ne: 'लाइभ अलर्ट खोल्नुहोस्' },
  alertsEnabled: { en: 'Live Alerts On', ne: 'लाइभ अलर्ट चालु छ' },
  cancelOrder: { en: 'Cancel Order', ne: 'अर्डर रद्द गर्नुहोस्' },
  cancelWindowHint: {
    en: 'You can cancel this order before kitchen preparation starts.',
    ne: 'चिया पकाउन सुरु हुनुअघि तपाईं यो अर्डर रद्द गर्न सक्नुहुन्छ।',
  },
  cancelBlockedHint: {
    en: 'Preparation has started — please call or WhatsApp Siya Chiya for urgent changes.',
    ne: 'चिया पकाउन सुरु भइसकेको छ — आकस्मिक परिवर्तनका लागि फोन वा ह्वाट्सएप गर्नुहोस्।',
  },
  printReceipt: { en: 'Print Receipt', ne: 'बिल प्रिन्ट गर्नुहोस्' },
  receiptOrderNo: { en: 'Order No', ne: 'अर्डर नं' },
  thankYouReceipt: {
    en: 'Thank you for ordering from Siya Chiya Birgunj!',
    ne: 'सिया चिया वीरगञ्जबाट अर्डर गर्नुभएकोमा धन्यवाद!',
  },
  shopClosedTitle: {
    en: 'Siya Chiya Kitchen is Currently Closed',
    ne: 'सिया चिया भान्सा हाल बन्द छ',
  },
  shopClosedDefault: {
    en: 'We are not taking new orders right now. Browse the menu and check back shortly.',
    ne: 'हामी अहिले नयाँ अर्डर लिइरहेका छैनौं। कृपया केहि समयपछि पुन: प्रयास गर्नुहोस्।',
  },
  shopBusyTitle: {
    en: 'Busy Tea Hour in Birgunj',
    ne: 'वीरगञ्जमा चियाको व्यस्त समय',
  },
  updateReadyTitle: {
    en: 'New Siya Chiya update ready',
    ne: 'सिया चियाको नयाँ अपडेट तयार छ',
  },
  updateReadyDesc: {
    en: 'Installs directly inside the app — no browser needed.',
    ne: 'ब्राउजर नखोली सिधै एपभित्रै अपडेट इन्स्टल हुन्छ।',
  },
  updateChecking: {
    en: 'Checking for app updates...',
    ne: 'एप अपडेट जाँच गरिँदैछ...',
  },
  updateDownloading: {
    en: 'Downloading update inside app...',
    ne: 'एपभित्रै अपडेट डाउनलोड हुँदैछ...',
  },
  updateInstalling: {
    en: 'Installing update inside app...',
    ne: 'एपभित्रै अपडेट इन्स्टल हुँदैछ...',
  },
  updateUpToDate: {
    en: 'Siya Chiya app is up to date',
    ne: 'सिया चिया एप पूर्ण रूपमा अपडेटेड छ',
  },
  updateFailed: {
    en: 'Could not check for updates',
    ne: 'अपडेट जाँच गर्न सकिएन',
  },
  updateInAppNoBrowser: {
    en: 'Direct in-app update — no external browser required.',
    ne: 'सिधै एपभित्रै अपडेट — बाहिरी ब्राउजर चाहिँदैन।',
  },
  checkForUpdates: {
    en: 'Check for App Update',
    ne: 'एप अपडेट जाँच गर्नुहोस्',
  },
  refreshNow: { en: 'Install Update Now', ne: 'अहिले अपडेट गर्नुहोस्' },
  navTrackShort: { en: 'Track', ne: 'ट्र्याक' },
  viewBag: { en: 'View Bag', ne: 'झोला हेर्नुहोस्' },
  itemSingular: { en: 'item', ne: 'परिकार' },
  itemPlural: { en: 'items', ne: 'परिकारहरू' },
  copyCode: { en: 'Tap to Copy', ne: 'कपी गर्नुहोस्' },
  copiedCode: { en: 'Copied!', ne: 'कपी भयो!' },
  recentOrdersHeading: { en: 'Your Recent Orders on This Device', ne: 'यस डिभाइसका हालैका अर्डरहरू' },
  trackLatestOrder: { en: 'Track Latest Order', ne: 'ताजा अर्डर ट्र्याक गर्नुहोस्' },
  useMyGps: { en: 'Use My GPS', ne: 'मेरो GPS प्रयोग गर्नुहोस्' },
  locatingGps: { en: 'Locating...', ne: 'खोजिँदैछ...' },
  shareOrder: { en: 'Share Order', ne: 'अर्डर सेयर गर्नुहोस्' },
  contactHeading: { en: 'Contact & Shop Location', ne: 'सम्पर्क र पसलको स्थान' },
  subscriptionsTab: { en: 'Tea Subscriptions', ne: 'दैनिक चिया सदस्यता' },
  footerExplore: { en: 'Order & Explore', ne: 'अर्डर र मेनु' },
  footerContact: { en: 'Birgunj Contact', ne: 'वीरगञ्ज सम्पर्क' },
  footerPortals: { en: 'Operations & Portals', ne: 'व्यवस्थापन पोर्टल' },
};

export function t(key: string, lang: Language): string {
  const entry = DICTIONARY[key];
  if (!entry) return key;
  return entry[lang] || entry.en;
}

export const ORDER_STATUS_LABELS: Record<string, { en: string; ne: string }> = {
  ORDER_PLACED: { en: 'Order Placed', ne: 'अर्डर प्राप्त' },
  ORDER_CONFIRMED: { en: 'Order Confirmed', ne: 'अर्डर पक्का' },
  PREPARING: { en: 'Preparing', ne: 'चिया पकाइँदै' },
  READY_FOR_PICKUP: { en: 'Ready for Pickup', ne: 'पिकअपको लागि तयार' },
  OUT_FOR_DELIVERY: { en: 'Out for Delivery', ne: 'डेलिभरीको बाटोमा' },
  DELIVERED: { en: 'Delivered', ne: 'डेलिभरी सम्पन्न' },
  CANCELLED: { en: 'Cancelled', ne: 'रद्द गरियो' },
  REJECTED: { en: 'Rejected', ne: 'अस्वीकृत' },
  FAILED_DELIVERY: { en: 'Failed Delivery', ne: 'डेलिभरी असफल' },
};
