/**
 * Multilingual UI dictionary for English (en), Hindi (hi), and Bengali (bn).
 */

import type { Locale } from '../types/commerce.ts';

export interface Translations {
  navShop: string;
  navBundles: string;
  navCompare: string;
  navOrders: string;
  navWorkspace: string;
  cartLabel: string;
  heroEyebrow: string;
  heroTrustMeta: string;
  savedLabel: string;
  tryAsking: string;
  heroTitle: string;
  heroSubtitle: string;
  conciergePlaceholder: string;
  askConcierge: string;
  voiceSearch: string;
  visualSearch: string;
  classicSearchPlaceholder: string;
  allCategories: string;
  curatedCollections: string;
  whyThisFits: string;
  honestCaveat: string;
  aiGeneratedLabel: string;
  reviewTruthTitle: string;
  priceIntelligenceTitle: string;
  whyThisPriceTitle: string;
  sizeAdvisorTitle: string;
  sellerTrustTitle: string;
  ecoImpactTitle: string;
  addToCart: string;
  buyNow: string;
  compareToggle: string;
  reportListing: string;
  sharedCartTitle: string;
  checkoutCta: string;
  darkMode: string;
  lightMode: string;
}

export const TRANSLATIONS: Record<Locale, Translations> = {
  en: {
    navShop: 'Shop',
    navBundles: 'Bundles',
    navCompare: 'Compare',
    navOrders: 'Orders',
    navWorkspace: 'Workspace',
    cartLabel: 'Cart',
    heroEyebrow: 'Trust-first shopping concierge',
    heroTrustMeta: 'Verified inventory only · Honest price history',
    savedLabel: 'Saved',
    tryAsking: 'Try asking:',
    heroTitle: 'Tell us who you are shopping for. We will be honest about every pick.',
    heroSubtitle:
      'Describe your need in plain language. Every recommendation is grounded in verified inventory, real 90-day price histories, and filtered reviews.',
    conciergePlaceholder: 'e.g. a birthday gift for my dad, he likes cricket, under 2000 rupees',
    askConcierge: 'Ask Kora',
    voiceSearch: 'Voice Concierge',
    visualSearch: 'Visual search',
    classicSearchPlaceholder: 'Or browse the catalog directly by keyword...',
    allCategories: 'All',
    curatedCollections: 'Curated collections',
    whyThisFits: 'Why this fits you',
    honestCaveat: 'Honest note',
    aiGeneratedLabel: 'AI-generated from verified catalog',
    reviewTruthTitle: 'Review Truth Score',
    priceIntelligenceTitle: 'Price Intelligence',
    whyThisPriceTitle: 'Why this price',
    sizeAdvisorTitle: 'Smart Size & Fit Advisor',
    sellerTrustTitle: 'Seller Trust & Scam Shield',
    ecoImpactTitle: 'Eco & Material Impact',
    addToCart: 'Add to cart',
    buyNow: 'Buy now',
    compareToggle: 'Compare',
    reportListing: 'Report listing',
    sharedCartTitle: 'Shared Cart',
    checkoutCta: 'Proceed to verified checkout',
    darkMode: 'Dark',
    lightMode: 'Light',
  },
  hi: {
    navShop: 'दुकान',
    navBundles: 'बंडल',
    navCompare: 'तुलना',
    navOrders: 'ऑर्डर',
    navWorkspace: 'वर्कस्पेस',
    cartLabel: 'कार्ट',
    heroEyebrow: 'भरोसेमंद एआई शॉपिंग साथी',
    heroTrustMeta: 'केवल सत्यापित स्टॉक · ईमानदार मूल्य इतिहास',
    savedLabel: 'सहेजे गए',
    tryAsking: 'यह पूछकर देखें:',
    heroTitle: 'बताइए आपको क्या चाहिए — हम हर सुझाव पर ईमानदार राय देंगे।',
    heroSubtitle:
      'सामान्य भाषा में लिखें या बोलें। हर सिफारिश असली इन्वेंटरी, 90 दिनों के मूल्य इतिहास और जाँची हुई समीक्षाओं पर आधारित है।',
    conciergePlaceholder: 'जैसे: पापा के जन्मदिन के लिए क्रिकेट का उपहार, 2000 रुपये के अंदर',
    askConcierge: 'कोरा से पूछें',
    voiceSearch: 'वॉइस कॉन्शियर्ज',
    visualSearch: 'फ़ोटो खोज',
    classicSearchPlaceholder: 'या सीधे कैटलॉग में खोजें...',
    allCategories: 'सभी',
    curatedCollections: 'चुनिंदा संग्रह',
    whyThisFits: 'यह आपके लिए क्यों सही है',
    honestCaveat: 'ईमानदार बात',
    aiGeneratedLabel: 'सत्यापित कैटलॉग से एआई-जनित',
    reviewTruthTitle: 'रिव्यू सत्यता स्कोर',
    priceIntelligenceTitle: 'मूल्य बुद्धिमत्ता',
    whyThisPriceTitle: 'इस कीमत का पारदर्शी विवरण',
    sizeAdvisorTitle: 'स्मार्ट साइज़ और फ़िट सलाहकार',
    sellerTrustTitle: 'विक्रेता भरोसा और स्कैम सुरक्षा',
    ecoImpactTitle: 'पर्यावरण और सामग्री प्रभाव',
    addToCart: 'कार्ट में जोड़ें',
    buyNow: 'अभी खरीदें',
    compareToggle: 'तुलना करें',
    reportListing: 'लिस्टिंग रिपोर्ट करें',
    sharedCartTitle: 'साझा कार्ट',
    checkoutCta: 'सुरक्षित चेकआउट करें',
    darkMode: 'डार्क',
    lightMode: 'लाइट',
  },
  bn: {
    navShop: 'দোকান',
    navBundles: 'বান্ডেল',
    navCompare: 'তুলনা',
    navOrders: 'অর্ডার',
    navWorkspace: 'ওয়ার্কস্পেস',
    cartLabel: 'কার্ট',
    heroEyebrow: 'বিশ্বস্ত এআই শপিং সঙ্গী',
    heroTrustMeta: 'শুধুমাত্র যাচাইকৃত স্টক · স্বচ্ছ দামের ইতিহাস',
    savedLabel: 'সংরক্ষিত',
    tryAsking: 'এগুলো জিজ্ঞেস করে দেখুন:',
    heroTitle: 'আপনার কী প্রয়োজন বলুন — প্রতিটি পছন্দে আমরা সৎ মতামত দেব।',
    heroSubtitle:
      'সহজ ভাষায় লিখুন বা বলুন। প্রতিটি সুপারিশ যাচাইকৃত স্টক, ৯০ দিনের দামের ইতিহাস এবং আসল রিভিউর ওপর ভিত্তি করে তৈরি।',
    conciergePlaceholder: 'যেমন: বাবার জন্মদিনের জন্য ক্রিকেট উপহার, ২০০০ টাকার মধ্যে',
    askConcierge: 'কোরাকে জিজ্ঞেস করুন',
    voiceSearch: 'ভয়েস কনসিয়ার্জ',
    visualSearch: 'ছবি দিয়ে খুঁজুন',
    classicSearchPlaceholder: 'অথবা সরাসরি ক্যাটালগ থেকে খুঁজুন...',
    allCategories: 'সব',
    curatedCollections: 'বাছাইকৃত সংগ্রহ',
    whyThisFits: 'কেন এটি আপনার জন্য উপযুক্ত',
    honestCaveat: 'সৎ মন্তব্য',
    aiGeneratedLabel: 'যাচাইকৃত ক্যাটালগ থেকে এআই-তৈরি',
    reviewTruthTitle: 'রিভিউ সত্যতা স্কোর',
    priceIntelligenceTitle: 'মূল্য বিশ্লেষণ',
    whyThisPriceTitle: 'এই দামের স্বচ্ছ হিসাব',
    sizeAdvisorTitle: 'স্মার্ট সাইজ ও ফিট পরামর্শদাতা',
    sellerTrustTitle: 'বিক্রেতার বিশ্বাসযোগ্যতা ও নিরাপত্তা',
    ecoImpactTitle: 'পরিবেশ ও উপাদান তথ্য',
    addToCart: 'কার্টে যোগ করুন',
    buyNow: 'এখনই কিনুন',
    compareToggle: 'তুলনা করুন',
    reportListing: 'রিপোর্ট করুন',
    sharedCartTitle: 'শেয়ার্ড কার্ট',
    checkoutCta: 'নিরাপদ চেকআউট করুন',
    darkMode: 'ডার্ক',
    lightMode: 'লাইট',
  },
};

export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'EN',
  hi: 'हिन्दी',
  bn: 'বাংলা',
};
