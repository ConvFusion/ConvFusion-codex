import type { MentorshipDirection, ProposalRole } from './mentorship-view.js';
export interface ProgressProposalLike {
    status: string;
    direction: MentorshipDirection;
    reviewFiles?: number | null;
    workspaceUpdatedAt?: string | null;
    createdAt?: string | null;
}
export interface ProgressViewerLike {
    myRole: ProposalRole;
}
export declare function acceptedProgressKey(proposal: ProgressProposalLike, viewer: ProgressViewerLike): string | null;
