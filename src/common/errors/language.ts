export function language(header?: string): 'ar' | 'en' {
  const requested = (header ?? '')
    .toLowerCase()
    .split(',')
    .map((value) => {
      const [locale, quality] = value.trim().split(/\s*;\s*q=/);
      return { language: locale?.split('-')[0], weight: Number(quality ?? 1) };
    })
    .filter(
      (item) =>
        item.weight > 0 && item.weight <= 1 && ['ar', 'en', '*'].includes(item.language ?? ''),
    )
    .sort((a, b) => b.weight - a.weight);
  return requested[0]?.language === 'ar' ? 'ar' : 'en';
}

const arabic: Record<string, string> = {
  INVALID_CREDENTIALS: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
  INVALID_CURRENT_PASSWORD: 'كلمة المرور الحالية غير صحيحة.',
  INVALID_OTP: 'رمز التحقق غير صحيح أو انتهت صلاحيته.',
  RATE_LIMITED: 'طلبات كثيرة. حاول مرة أخرى لاحقاً.',
  EMAIL_ALREADY_REGISTERED: 'البريد الإلكتروني مسجل بالفعل.',
  PHONE_REQUIRED: 'أضف رقم هاتف قبل الحجز.',
  ROUND_FULL: 'لا توجد مقاعد متاحة.',
  ROUND_HAS_BOOKINGS: 'لا يمكن تعديل أو حذف دورة لها حجوزات.',
  REFUNDS_REQUIRED: 'راجع الإيصالات وأكد إتمام رد المبالغ يدوياً أولاً.',
  DUPLICATE_BOOKING: 'سبق لك الحجز في هذه الدورة.',
  INVALID_REFERENCE_FILE: 'ارفع ملفاً مرجعياً خاصاً بك أولاً.',
  VALIDATION_ERROR: 'تحقق من الحقول المطلوبة وصحة البيانات.',
  RECORDING_REQUIRED: 'رابط التسجيل مطلوب.',
  SESSION_IN_FUTURE: 'لا يمكن تسجيل جلسة مستقبلية.',
};
export function localizedError(
  header: string | undefined,
  status: number,
  code: string,
  message: string,
) {
  if (language(header) !== 'ar') return message;
  const fallback: Record<number, string> = {
    401: 'يرجى تسجيل الدخول.',
    403: 'ليس لديك صلاحية لهذا الإجراء.',
    404: 'العنصر المطلوب غير موجود.',
    409: 'يتعارض الطلب مع الحالة الحالية.',
    500: 'حدث خطأ غير متوقع.',
  };
  return arabic[code] ?? fallback[status] ?? 'تعذر تنفيذ الطلب. تحقق من البيانات.';
}
