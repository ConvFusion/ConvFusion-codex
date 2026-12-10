export declare const NAV_ICON_MARK = "data-convfusion-nav-icon";
export declare const NAV_SECTION_LABEL = "ConvFusion";
export interface MinimalElement {
    textContent: string | null;
    parentNode: MinimalElement | null;
    getAttribute(name: string): string | null;
    setAttribute(name: string, value: string): void;
    querySelector(selector: string): MinimalElement | null;
    replaceChild(newNode: MinimalElement, oldNode: MinimalElement): MinimalElement;
}
export interface MinimalDocument {
    createElement(tag: string): MinimalElement;
    querySelectorAll(selector: string): ArrayLike<MinimalElement>;
}
export declare function applyNavIcon(doc: MinimalDocument, logoUrl: string): number;
export declare function installNavIcon(logoUrl: string): () => void;
