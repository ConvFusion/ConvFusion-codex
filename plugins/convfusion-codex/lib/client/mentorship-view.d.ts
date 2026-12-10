export type MentorshipDirection = 'SEEK_MENTOR' | 'SEEK_STUDENT';
export type ProposalRole = 'mentor' | 'researcher';
export type ProposalFileSide = 'owner' | 'mentor';
export interface ProposalViewLike {
    direction: MentorshipDirection;
    mentorId?: string | null;
    researcherId?: string | null;
    proposedById?: string | null;
}
export interface MentorshipView {
    myRole: ProposalRole;
    iAmOwner: boolean;
    mySide: ProposalFileSide;
    otherSide: ProposalFileSide;
    iProposed: boolean;
    iAmAcceptor: boolean;
    iAmPayer: boolean;
}
export declare function mentorshipView(proposal: ProposalViewLike, myAccountId: string | null): MentorshipView;
