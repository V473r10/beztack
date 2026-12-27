import { AuthResultError } from "./auth-error-messages";
import { translate } from "./i18n/translate";

const TOO_MANY_REQUESTS_STATUS = 429;

/**
 * better-auth's organization error codes and their keys in the `codes` group of the organization errors
 * (`plugins/organization/error-codes.mjs` in better-auth 1.7).
 */
const ERROR_KEYS = new Map<string, string>([
  ["MEMBER_NOT_FOUND", "memberNotFound"],
  ["USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION", "membersOnly"],
  ["YOU_ARE_NOT_A_MEMBER_OF_THIS_ORGANIZATION", "membersOnly"],
  ["YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER", "onlyOwner"],
  ["YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER", "onlyOwner"],
  ["ROLE_NOT_FOUND", "roleNotFound"],

  ["YOU_ARE_NOT_ALLOWED_TO_CREATE_A_NEW_ORGANIZATION", "notAllowed"],
  ["YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_ORGANIZATION", "notAllowed"],
  ["YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_ORGANIZATION", "notAllowed"],
  ["YOU_ARE_NOT_ALLOWED_TO_ACCESS_THIS_ORGANIZATION", "notAllowed"],
  ["YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER", "notAllowed"],
  ["YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER", "notAllowed"],
  ["YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION", "notAllowed"],
  ["YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE", "notAllowed"],
  ["YOU_ARE_NOT_ALLOWED_TO_CANCEL_THIS_INVITATION", "notAllowed"],
  ["YOU_ARE_NOT_ALLOWED_TO_LIST_INVITATIONS", "notAllowed"],
  ["YOU_ARE_NOT_ALLOWED_TO_CREATE_A_NEW_TEAM", "notAllowed"],
  ["YOU_ARE_NOT_ALLOWED_TO_CREATE_TEAMS_IN_THIS_ORGANIZATION", "notAllowed"],
  ["YOU_ARE_NOT_ALLOWED_TO_DELETE_TEAMS_IN_THIS_ORGANIZATION", "notAllowed"],
  ["YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_TEAM", "notAllowed"],
  ["YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_TEAM", "notAllowed"],
  ["YOU_ARE_NOT_ALLOWED_TO_CREATE_A_NEW_TEAM_MEMBER", "notAllowed"],
  ["YOU_ARE_NOT_ALLOWED_TO_REMOVE_A_TEAM_MEMBER", "notAllowed"],
  ["YOU_CAN_NOT_ACCESS_THE_MEMBERS_OF_THIS_TEAM", "notAllowed"],

  ["NO_ACTIVE_ORGANIZATION", "organizationNotFound"],
  ["ORGANIZATION_NOT_FOUND", "organizationNotFound"],
  ["ORGANIZATION_ALREADY_EXISTS", "slugTaken"],
  ["ORGANIZATION_SLUG_ALREADY_TAKEN", "slugTaken"],
  ["YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_ORGANIZATIONS", "organizationLimit"],
  ["ORGANIZATION_MEMBERSHIP_LIMIT_REACHED", "memberLimit"],

  ["USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION", "alreadyMember"],
  ["USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION", "alreadyInvited"],
  ["INVITATION_LIMIT_REACHED", "invitationLimit"],
  ["INVITATION_NOT_FOUND", "invitationNotFound"],
  ["FAILED_TO_RETRIEVE_INVITATION", "invitationNotFound"],
  ["INVITER_IS_NO_LONGER_A_MEMBER_OF_THE_ORGANIZATION", "inviterLeft"],
  ["YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION", "wrongRecipient"],
  ["EMAIL_VERIFICATION_REQUIRED_BEFORE_ACCEPTING_OR_REJECTING_INVITATION", "verifyEmail"],
  ["EMAIL_VERIFICATION_REQUIRED_FOR_INVITATION", "verifyEmail"],

  ["TEAM_ALREADY_EXISTS", "teamExists"],
  ["TEAM_NOT_FOUND", "teamNotFound"],
  ["YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_TEAMS", "teamLimit"],
  ["UNABLE_TO_REMOVE_LAST_TEAM", "lastTeam"],
  ["TEAM_MEMBER_LIMIT_REACHED", "teamMemberLimit"],
  ["USER_IS_NOT_A_MEMBER_OF_THE_TEAM", "notInTeam"],
]);

/**
 * What the person reads when an organization request fails, never the server's own text.
 * `fallbackKey` names the action that failed, for an error without a known code.
 */
export function organizationErrorMessage(error: unknown, fallbackKey: string): string {
  if (error instanceof AuthResultError) {
    const key = ERROR_KEYS.get(error.code ?? "");
    if (key) {
      return translate(`organizations.errors.codes.${key}`);
    }
    if (error.status === TOO_MANY_REQUESTS_STATUS) {
      return translate("notifications.auth.errors.tooManyRequests");
    }
  }
  return translate(fallbackKey);
}
