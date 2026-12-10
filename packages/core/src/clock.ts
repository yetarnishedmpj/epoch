import type { WorldDate } from "@epoch/contracts";
export function advanceMonths(date: WorldDate, months = 1): WorldDate {
  if (!Number.isInteger(months) || months < 0)
    throw new Error("months must be a non-negative integer");
  const absolute = date.year * 12 + (date.month - 1) + months;
  return { year: Math.floor(absolute / 12), month: (absolute % 12) + 1 };
}
