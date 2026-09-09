export type PricingPreviewInput = {
  rubAmount: string;
  rapiraRate: string;
  economyPercent: string;
  rivantPercent: string;
  merchantPercent: string;
  merchantMinPercent: string;
};

export type PricingPreview = {
  rate: string;
  usdtAmount: string;
};

const ZERO = BigInt(0);
const TEN = BigInt(10);
const MIN_RUB_CENTS = BigInt(500_000);
const PERCENT_SCALE = BigInt(1_000_000);
const RUB_TO_USDT_SCALE = BigInt("100000000000000");

function decimalUnits(value: string, scale: number) {
  const match = value.trim().match(new RegExp(`^(?:0|[1-9]\\d*)(?:\\.(\\d{1,${scale}}))?$`));
  if (!match) throw new Error("Pricing value is not a supported positive decimal.");
  const [whole = "0"] = value.trim().split(".");
  const fraction = (match[1] ?? "").padEnd(scale, "0");
  return BigInt(whole) * TEN ** BigInt(scale) + BigInt(fraction || "0");
}

function roundPositive(numerator: bigint, denominator: bigint) {
  if (numerator < ZERO || denominator <= ZERO) throw new Error("Pricing value is outside the supported range.");
  return (numerator + denominator / BigInt(2)) / denominator;
}

function formatUnits(value: bigint, scale: number) {
  if (value <= ZERO) throw new Error("Pricing result must be positive.");
  const base = TEN ** BigInt(scale);
  const whole = value / base;
  const fraction = (value % base).toString().padStart(scale, "0");
  return `${whole}.${fraction}`;
}

export function calculatePricingPreview(input: PricingPreviewInput): PricingPreview {
  const rubCents = decimalUnits(input.rubAmount, 2);
  const rapiraRateUnits = decimalUnits(input.rapiraRate, 8);
  const economyUnits = decimalUnits(input.economyPercent, 4);
  const rivantUnits = decimalUnits(input.rivantPercent, 4);
  const merchantUnits = decimalUnits(input.merchantPercent, 4);
  const merchantMinUnits = decimalUnits(input.merchantMinPercent, 4);

  if (rubCents < MIN_RUB_CENTS || merchantUnits < merchantMinUnits) {
    throw new Error("Pricing configuration is unavailable for this amount.");
  }

  const clientBonusUnits = economyUnits - rivantUnits - merchantUnits;
  if (clientBonusUnits < ZERO) throw new Error("Pricing configuration produces a negative client bonus.");

  // Percent values have four decimals. 100% therefore equals 1,000,000 units.
  const clientRateUnits = roundPositive(rapiraRateUnits * (PERCENT_SCALE + clientBonusUnits), PERCENT_SCALE);
  // RUB has two decimals and USDT has eight: cents × 10^14 / rate(8).
  const usdtUnits = roundPositive(rubCents * RUB_TO_USDT_SCALE, clientRateUnits);

  return {
    rate: formatUnits(clientRateUnits, 8),
    usdtAmount: formatUnits(usdtUnits, 8),
  };
}
