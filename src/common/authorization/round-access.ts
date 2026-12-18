import type { Booking, Prisma } from '@prisma/client';
import { courseAccessStatuses, hasCourseAccess } from '../business/bookings.js';

// Paid seats stay reserved through cancellation review, even when delivery is revoked.
export const reservedSeat: Prisma.BookingWhereInput = {
  OR: [{ status: { in: courseAccessStatuses } }, { accessOverride: true }],
};

export const deliveryAccess: Prisma.BookingWhereInput = {
  OR: [{ accessOverride: true }, { accessOverride: null, status: { in: courseAccessStatuses } }],
};

export function canAccess(booking: Pick<Booking, 'accessOverride' | 'status'>) {
  return booking.accessOverride ?? hasCourseAccess(booking.status);
}
