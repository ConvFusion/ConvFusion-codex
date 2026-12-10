import type { MentorshipDirection, ProposalRole } from './mentorship-view.js'

export interface ProgressProposalLike {
  status: string
  direction: MentorshipDirection
  reviewFiles?: number | null
  workspaceUpdatedAt?: string | null
  createdAt?: string | null
}

export interface ProgressViewerLike {
  myRole: ProposalRole
}

function mentorUploadedAfterProposal({ workspaceUpdatedAt, createdAt }: ProgressProposalLike): boolean {
  if (typeof workspaceUpdatedAt !== 'string' || typeof createdAt !== 'string') return false
  return Date.parse(workspaceUpdatedAt) > Date.parse(createdAt)
}

export function acceptedProgressKey(
  proposal: ProgressProposalLike,
  viewer: ProgressViewerLike,
): string | null {
  if (proposal.status !== 'ACCEPTED') return null
  const prefix = 'community.mentor.progress.'
  const nonOwnerDelivered = typeof proposal.reviewFiles === 'number' && proposal.reviewFiles > 0
  const seekingMentor = proposal.direction === 'SEEK_MENTOR'

  if (viewer.myRole === 'mentor') {
    const guided = seekingMentor ? nonOwnerDelivered : mentorUploadedAfterProposal(proposal)
    return prefix + (guided ? 'iGuided' : 'iToGuide')
  }

  return prefix + (seekingMentor
    ? (nonOwnerDelivered ? 'mentorGuided' : 'awaitingMentor')
    : (nonOwnerDelivered ? 'iDelivered' : 'iToDeliver'))
}
