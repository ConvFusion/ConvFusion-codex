
export type MentorshipDirection = 'SEEK_MENTOR' | 'SEEK_STUDENT'

export type ProposalRole = 'mentor' | 'researcher'

export type ProposalFileSide = 'owner' | 'mentor'

export interface ProposalViewLike {
  direction: MentorshipDirection
  mentorId?: string | null
  researcherId?: string | null
  proposedById?: string | null
}

export interface MentorshipView {
  myRole: ProposalRole
  iAmOwner: boolean
  mySide: ProposalFileSide
  otherSide: ProposalFileSide
  iProposed: boolean
  iAmAcceptor: boolean
  iAmPayer: boolean
}

export function mentorshipView(
  proposal: ProposalViewLike,
  myAccountId: string | null,
): MentorshipView {
  const myRole: ProposalRole =
    myAccountId && proposal.mentorId === myAccountId ? 'mentor' : 'researcher'
  const direction = proposal.direction
  const iAmOwner = direction === 'SEEK_MENTOR' ? myRole === 'researcher' : myRole === 'mentor'
  const proposerRole: ProposalRole = direction === 'SEEK_MENTOR' ? 'mentor' : 'researcher'
  const iProposed =
    proposal.proposedById != null ? proposal.proposedById === myAccountId : myRole === proposerRole
  return {
    myRole,
    iAmOwner,
    mySide: iAmOwner ? 'owner' : 'mentor',
    otherSide: iAmOwner ? 'mentor' : 'owner',
    iProposed,
    iAmAcceptor: !iProposed,
    // 两个方向的押金都从学生账户冻结。
    iAmPayer: myRole === 'researcher',
  }
}
