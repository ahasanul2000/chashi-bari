import type { Dict } from './index';

/** বিক্রির সব পাতায় ব্যবহৃত শব্দ (অবস্থা, ধরন, টাকা) */
export const SA = {
  // অর্ডারের অবস্থা
  stPending: ['Pending', 'Pending'],
  stConfirmed: ['Confirmed', 'Confirmed'],
  stPacked: ['Packed', 'Packed'],
  stShipped: ['Shipped', 'Shipped'],
  stDelivered: ['Delivered', 'Delivered'],
  stPartial: ['আংশিক delivered', 'Partly delivered'],
  stReturned: ['Returned', 'Returned'],
  stCancelled: ['বাতিল', 'Cancelled'],
  stCompleted: ['সম্পন্ন', 'Completed'],
  // বিক্রির ধরন
  chOnline: ['অনলাইন', 'Online'],
  chPos: ['দোকান', 'Shop'],
  chWholesale: ['Wholesale', 'Wholesale'],
  // টাকা
  account: ['Account', 'Account'],
  amount: ['টাকা', 'Amount'],
  paid: ['পাওয়া গেছে', 'Paid'],
  due: ['বাকি', 'Due'],
  addPayment: ['আরেকভাবে টাকা', 'Add another payment'],
  paymentRow: ['টাকা নেওয়া', 'Payment'],
  removePayment: ['এই payment সরান', 'Remove this payment'],
  receive: ['নেওয়া', 'Received'],
  refund: ['ফেরত', 'Refund'],
  subtotal: ['পণ্যের দাম', 'Items'],
  deliveryCharge: ['Delivery charge', 'Delivery charge'],
  discount: ['Discount', 'Discount'],
  total: ['মোট বিল', 'Total'],
  cod: ['COD', 'COD'],
  walkIn: ['সাধারণ ক্রেতা', 'Walk-in customer'],
  risky: ['ঝুঁকিপূর্ণ', 'Risky'],
  blacklisted: ['Blacklist', 'Blacklisted'],
  riskHint: (n: number) => [`${n}টা return — advance নিয়ে নিন`, `${n} returns — consider taking an advance`],
} satisfies Dict;
