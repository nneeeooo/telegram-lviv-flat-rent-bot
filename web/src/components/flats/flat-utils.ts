import type {
  BathtubStatus,
  BedStatus,
  FlatListing,
  FlatStatus,
  Heating,
  Remont,
  Seller,
  WashingMachineStatus,
} from "@/types/flat";

export const REMONT_LABELS: Record<Remont, string> = {
  novobudova: "Новобудова",
  norm: "Норм ремонт",
  babkin: "Бабкин ремонт",
  vsratyi: "Всратий ремонт",
  unknown: "Не вказано",
};

export const HEATING_LABELS: Record<Heating, string> = {
  individual: "Індивідуальне",
  central: "Центральне",
  unknown: "Не вказано",
};

export const SELLER_LABELS: Record<Seller, string> = {
  owner: "Власник",
  agency: "Ріелтор",
  unknown: "Не вказано",
};

export const STATUS_LABELS: Record<FlatStatus, string> = {
  new: "Нове",
  viewed: "Переглянуто",
  saved: "Збережено",
  contacted: "Зв'язались",
  hidden: "Приховано",
};

export const SOURCE_LABELS: Record<FlatListing["source"], string> = {
  olx: "OLX",
  lun: "ЛУН",
  domria: "DOM.RIA",
  viktor: "Viktor",
};

export function getSourceLabel(flat: Pick<FlatListing, "source" | "sourceLabel">): string {
  return flat.sourceLabel || SOURCE_LABELS[flat.source] || flat.source;
}

export function getCardThumbUrl(url: string): string {
  return url.replace(
    "https://market-images.lunstatic.net/lun-ua/1200/1200/images/",
    "https://market-images.lunstatic.net/lun-ua/600/450/images/"
  );
}

export function isGeminiChecked(
  flat: Pick<
    FlatListing,
    | "remont"
    | "doubleBed"
    | "bathtub"
    | "washingMachine"
    | "geminiNotes"
    | "internetPhoto"
  >
): boolean {
  return (
    flat.geminiNotes.length > 0 ||
    flat.remont !== "unknown" ||
    flat.doubleBed !== "unknown" ||
    flat.bathtub !== "unknown" ||
    flat.washingMachine !== "unknown" ||
    flat.internetPhoto
  );
}

export function getScoreMeta(score: number): {
  emoji: string;
  label: string;
  badgeClass: string;
} {
  if (score >= 4) {
    return {
      emoji: "🟢",
      label: `🟢 ${score}/5`,
      badgeClass: "bg-emerald-600 text-white hover:bg-emerald-600 border-transparent",
    };
  }
  if (score === 3) {
    return {
      emoji: "🟡",
      label: `🟡 ${score}/5`,
      badgeClass: "bg-amber-500 text-white hover:bg-amber-500 border-transparent",
    };
  }
  return {
    emoji: "🔴",
    label: `🔴 ${score}/5`,
    badgeClass: "bg-rose-600 text-white hover:bg-rose-600 border-transparent",
  };
}

export function formatMoney(amount: number, currency: "UAH" | "USD"): string {
  const formatted = Math.round(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return currency === "USD" ? `$${formatted}` : `${formatted} ₴`;
}

export function formatFlatPrices(
  flat: Pick<FlatListing, "priceUah" | "priceUsd">,
  currency: "UAH" | "USD" = "UAH"
): { primary: string; secondary: string } {
  if (currency === "USD") {
    return {
      primary: formatMoney(flat.priceUsd, "USD"),
      secondary: formatMoney(flat.priceUah, "UAH"),
    };
  }
  return {
    primary: formatMoney(flat.priceUah, "UAH"),
    secondary: formatMoney(flat.priceUsd, "USD"),
  };
}

export function formatBedStatus(status: BedStatus): {
  label: string;
  tone: "positive" | "negative" | "neutral";
} {
  switch (status) {
    case "yes":
      return { label: "✅ Двоспальне ліжко", tone: "positive" };
    case "no":
      return { label: "🚩 Немає двоспального", tone: "negative" };
    default:
      return { label: "❔ Ліжко не вказано", tone: "neutral" };
  }
}

export function formatBathtubStatus(status: BathtubStatus): {
  label: string;
  tone: "positive" | "negative" | "neutral";
} {
  switch (status) {
    case "bathtub":
      return { label: "✅ Ванна", tone: "positive" };
    case "shower":
      return { label: "🚩 Душ", tone: "negative" };
    default:
      return { label: "❔ Санвузол не вказано", tone: "neutral" };
  }
}

export function formatWashingMachineStatus(status: WashingMachineStatus): {
  label: string;
  tone: "positive" | "negative" | "neutral";
} {
  switch (status) {
    case "front_load":
      return { label: "✅ Пральна (фронтальна)", tone: "positive" };
    case "top_load":
      return { label: "✅ Пральна (вертикальна)", tone: "positive" };
    case "none":
      return { label: "🚩 Без пральної", tone: "negative" };
    default:
      return { label: "❔ Пральна не вказано", tone: "neutral" };
  }
}

export function getGoogleMapsUrl(
  flat: Pick<FlatListing, "lat" | "lon" | "street" | "house" | "district">
): string {
  if (flat.lat != null && flat.lon != null) {
    return `https://www.google.com/maps/search/?api=1&query=${flat.lat},${flat.lon}`;
  }
  const parts = [flat.street, flat.house, flat.district, "Львів"].filter(Boolean);
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(parts.join(", "))}`;
}

export function formatPublishedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("uk-UA", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
