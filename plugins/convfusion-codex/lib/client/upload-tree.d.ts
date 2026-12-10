export interface UploadPlanEntry {
    relPath: string;
    size: number;
}
export interface UploadTreeNode {
    kind: 'dir' | 'file';
    name: string;
    path: string;
    count: number;
    bytes: number;
    placeholder: boolean;
    children: UploadTreeNode[];
}
export declare function treeFilePaths(nodes: readonly UploadTreeNode[]): string[];
export declare function nodeFilePaths(node: UploadTreeNode): string[];
export declare function folderState(node: UploadTreeNode, selection: ReadonlySet<string>): 'all' | 'some' | 'none';
export declare function flattenSingleRoot(nodes: readonly UploadTreeNode[]): {
    nodes: UploadTreeNode[];
    prefix: string;
};
export declare function buildUploadTree(files: readonly UploadPlanEntry[]): UploadTreeNode[];
