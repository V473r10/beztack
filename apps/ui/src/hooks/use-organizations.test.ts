import { useQuery } from "@tanstack/react-query";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invalidateQueries: vi.fn(),
  session: { user: { id: "user_1" } } as { user: { id: string } } | null,
  setActive: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  useMutation: vi.fn((options: unknown) => options),
}));

vi.mock("@tanstack/react-query", () => ({
  useMutation: mocks.useMutation,
  useQuery: vi.fn(),
  useQueryClient: () => ({
    invalidateQueries: mocks.invalidateQueries,
  }),
}));

vi.mock("@/env", () => ({
  env: {
    VITE_API_URL: "https://api.example.test",
    VITE_DEFAULT_CURRENCY: "USD",
    VITE_DEFAULT_LOCALE: "en-US",
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: mocks.session }),
    organization: {
      acceptInvitation: vi.fn(),
      addTeamMember: vi.fn(),
      cancelInvitation: vi.fn(),
      create: vi.fn(),
      createTeam: vi.fn(),
      delete: vi.fn(),
      getFullOrganization: vi.fn(),
      inviteMember: vi.fn(),
      leave: vi.fn(),
      list: vi.fn(),
      listInvitations: vi.fn(),
      listMembers: vi.fn(),
      listTeamMembers: vi.fn(),
      listTeams: vi.fn(),
      rejectInvitation: vi.fn(),
      removeMember: vi.fn(),
      removeTeam: vi.fn(),
      removeTeamMember: vi.fn(),
      setActive: mocks.setActive,
      update: vi.fn(),
      updateMemberRole: vi.fn(),
    },
  },
}));

import { authClient } from "@/lib/auth-client";
import { setTranslateSource } from "@/lib/i18n/translate";
import { translator } from "@/test/translator";
import {
  useAcceptInvitation,
  useActiveOrganization,
  useAddTeamMember,
  useCancelInvitation,
  useCreateOrganization,
  useCreateTeam,
  useDeleteOrganization,
  useDeleteTeam,
  useInviteMember,
  useLeaveOrganization,
  useRejectInvitation,
  useRemoveMember,
  useRemoveTeamMember,
  useSetActiveOrganization,
  useUpdateMemberRole,
  useUpdateOrganization,
} from "./use-organizations";

describe("useActiveOrganization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not ask the API for the active organization without a session", () => {
    mocks.session = null;

    useActiveOrganization();

    expect(vi.mocked(useQuery)).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
  });

  it("asks for it once someone is signed in", () => {
    mocks.session = { user: { id: "user_1" } };

    useActiveOrganization();

    expect(vi.mocked(useQuery)).toHaveBeenCalledWith(expect.objectContaining({ enabled: true }));
  });
});

describe("useSetActiveOrganization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.setActive.mockResolvedValue({ data: null });
  });

  it("invalidates organization-scoped subscription state when active organization changes", async () => {
    const mutation = useSetActiveOrganization() as unknown as {
      mutationFn: (organizationId: string) => Promise<unknown>;
      onSuccess: () => void;
    };

    await mutation.mutationFn("org_new");
    mutation.onSuccess();

    expect(mocks.setActive).toHaveBeenCalledWith({
      organizationId: "org_new",
    });
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ["activeOrganization"],
    });
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ["subscriptions"],
    });
  });
});

describe("useCancelInvitation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("invalidates the organization invitation lists, not a key built from the invitation id", () => {
    const mutation = useCancelInvitation() as unknown as {
      onSuccess: (data: unknown, variables: { invitationId: string }) => void;
    };

    mutation.onSuccess(undefined, { invitationId: "inv_1" });

    expect(mocks.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ["organizationInvitations"],
    });
    expect(mocks.invalidateQueries).not.toHaveBeenCalledWith({
      queryKey: ["organizationInvitations", "inv_1"],
    });
  });
});

type Mutation = {
  mutationFn: (variables: unknown) => Promise<unknown>;
  onSuccess: (data: unknown, variables: unknown) => void;
  onError: (error: unknown) => void;
};

/** Runs a mutation as TanStack Query does: `onSuccess` unless `mutationFn` rejects. */
async function run(mutation: unknown, variables: unknown): Promise<void> {
  const { mutationFn, onSuccess, onError } = mutation as Mutation;
  try {
    onSuccess(await mutationFn(variables), variables);
  } catch (error) {
    onError(error);
  }
}

const client = authClient.organization;

describe("member mutations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("removes a member by member id", async () => {
    vi.mocked(client.removeMember).mockResolvedValue({ data: {}, error: null } as never);

    await run(useRemoveMember(), { organizationId: "org_1", memberId: "member_2" });

    expect(client.removeMember).toHaveBeenCalledWith({
      organizationId: "org_1",
      memberIdOrEmail: "member_2",
    });
    expect(mocks.toastSuccess).toHaveBeenCalledOnce();
    expect(mocks.invalidateQueries).toHaveBeenCalled();
  });

  it("changes a role by member id", async () => {
    vi.mocked(client.updateMemberRole).mockResolvedValue({ data: {}, error: null } as never);

    await run(useUpdateMemberRole(), {
      organizationId: "org_1",
      memberId: "member_2",
      data: { role: "admin" },
    });

    expect(client.updateMemberRole).toHaveBeenCalledWith({
      organizationId: "org_1",
      memberId: "member_2",
      role: "admin",
    });
    expect(mocks.toastSuccess).toHaveBeenCalledOnce();
  });
});

const TEAM_MEMBER = { teamId: "team_1", userId: "user_2" };
const MEMBER = { organizationId: "org_1", memberId: "member_2" };

/** Every mutation hook: the client method it calls, its variables and its general error. */
const MUTATIONS = [
  ["create", useCreateOrganization, { name: "Acme", slug: "acme" }, "createOrganization"],
  ["update", useUpdateOrganization, { organizationId: "org_1", data: {} }, "updateOrganization"],
  ["delete", useDeleteOrganization, "org_1", "deleteOrganization"],
  ["setActive", useSetActiveOrganization, "org_1", "changeActive"],
  ["inviteMember", useInviteMember, { organizationId: "org_1", data: {} }, "invite"],
  ["updateMemberRole", useUpdateMemberRole, { ...MEMBER, data: { role: "admin" } }, "updateRole"],
  ["removeMember", useRemoveMember, MEMBER, "removeMember"],
  ["leave", useLeaveOrganization, "org_1", "leave"],
  ["acceptInvitation", useAcceptInvitation, "inv_1", "acceptInvitation"],
  ["rejectInvitation", useRejectInvitation, "inv_1", "rejectInvitation"],
  ["cancelInvitation", useCancelInvitation, { invitationId: "inv_1" }, "cancelInvitation"],
  ["createTeam", useCreateTeam, { data: { name: "Core" } }, "createTeam"],
  ["removeTeam", useDeleteTeam, { teamId: "team_1" }, "deleteTeam"],
  ["addTeamMember", useAddTeamMember, TEAM_MEMBER, "addTeamMember"],
  ["removeTeamMember", useRemoveTeamMember, TEAM_MEMBER, "removeTeamMember"],
] as const;

describe.each(MUTATIONS)("a failed %s", (method, useHook, variables, generalKey) => {
  beforeEach(async () => {
    vi.clearAllMocks();
    setTranslateSource({ t: await translator("es") });
  });
  afterAll(() => setTranslateSource(undefined));

  const failWith = (error: Record<string, unknown>) =>
    vi.mocked(client[method]).mockResolvedValue({ data: null, error } as never);

  const expectOnlyError = (message: string) => {
    expect(mocks.toastError.mock.calls).toEqual([[message]]);
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(mocks.invalidateQueries).not.toHaveBeenCalled();
  };

  it("shows the translation of the error code, never a success", async () => {
    failWith({ code: "MEMBER_NOT_FOUND", message: "Member not found", status: 400 });

    await run(useHook(), variables);

    expectOnlyError(
      "No encontramos a ese miembro en la organización. Recargá la página y probá de nuevo.",
    );
  });

  it("shows its general message, not the server's text, for an unknown code", async () => {
    failWith({ code: "FUTURE_ERROR", message: "Raw English error", status: 400 });

    await run(useHook(), variables);

    expectOnlyError((await translator("es"))(`organizations.errors.${generalKey}`));
  });

  it("shows its general message when the request never reaches the API", async () => {
    vi.mocked(client[method]).mockRejectedValue(new TypeError("Failed to fetch"));

    await run(useHook(), variables);

    expectOnlyError((await translator("es"))(`organizations.errors.${generalKey}`));
  });
});
