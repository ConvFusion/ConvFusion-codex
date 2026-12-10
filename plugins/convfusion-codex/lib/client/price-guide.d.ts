export interface PriceGuideLike {
    minAllowed: number;
    recommendedMin: number;
    recommendedMax: number;
    tokenValueFen: number;
    tiers: Array<{
        jcrLevel: number;
        ccfLevel: string | null;
        label: string;
        tokens: number;
    }>;
}
export interface PriceOption {
    tokens: number;
    label: string;
}
export declare const MAX_ASKING_FEE = 1000000;
export declare function priceOptionsOf(guide: PriceGuideLike | null | undefined): PriceOption[];
export declare function defaultPriceOf(guide: PriceGuideLike | null | undefined): number | undefined;
export declare function normalizePrice(input: string | number | null | undefined): number | null;
export declare function validatePrice(tokens: number | null, guide: PriceGuideLike | null | undefined): 'empty' | 'tooHigh' | null;
export declare function formatTokenYuan(tokens: number | null, tokenValueFen: number | null | undefined): string | null;
