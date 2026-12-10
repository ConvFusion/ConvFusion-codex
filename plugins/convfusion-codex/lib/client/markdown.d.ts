export type MdInline = {
    kind: 'text';
    text: string;
} | {
    kind: 'bold';
    text: string;
} | {
    kind: 'italic';
    text: string;
} | {
    kind: 'strike';
    text: string;
} | {
    kind: 'code';
    text: string;
} | {
    kind: 'link';
    text: string;
    href: string;
};
export type MdBlock = {
    kind: 'heading';
    level: number;
    text: string;
} | {
    kind: 'paragraph';
    text: string;
} | {
    kind: 'list';
    ordered: boolean;
    items: string[];
} | {
    kind: 'quote';
    text: string;
} | {
    kind: 'code';
    lang: string;
    text: string;
} | {
    kind: 'table';
    head: string[];
    rows: string[][];
} | {
    kind: 'hr';
};
export declare function parseMarkdownBlocks(src: string): MdBlock[];
export declare function parseInline(src: string): MdInline[];
