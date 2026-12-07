import Link from "next/link";
import { connection } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect, notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";

export const instant = false;

const powers = {
  executive: {
    name: "Poder Executivo",
    shortName: "Executivo",
    description:
      "Administração federal, atos do governo e execução das políticas aprovadas na simulação.",
    icon: "01",
  },
  legislative: {
    name: "Poder Legislativo",
    shortName: "Legislativo",
    description:
      "Congresso Nacional, tramitação em duas casas, votação e acompanhamento das leis.",
    icon: "02",
  },
  judiciary: {
    name: "Poder Judiciário",
    shortName: "Judiciário",
    description:
      "Processos simulados, decisões fundamentadas e consulta à legislação vigente.",
    icon: "03",
  },
} as const;

type Branch = keyof typeof powers;

const branchBySlug: Record<string, Branch> = {
  executivo: "executive",
  legislativo: "legislative",
  judiciario: "judiciary",
};

type Office = {
  institution_code: string;
  institution_name: string;
  office_code: string;
  office_title: string;
  occupant_name: string | null;
  selection_method: string;
  mandate_status: string | null;
  seats: number;
  start_turn?: number | null;
  end_turn?: number | null;
};

type GovernmentAct = {
  id: string;
  act_number: number;
  act_type: string;
  title: string;
  summary: string;
  full_text: string;
  policy_domain: string;
  impact_direction: string;
  impact_strength: number;
  status: string;
  created_at: string;
};

type CabinetMember = {
  appointment_id: string | null;
  mandate_id: string;
  profile_id: string;
  display_name: string;
  portfolio: string;
  appointed_turn: number | null;
  dismissed_turn: number | null;
  mandate_status: string;
  is_current: boolean;
};

type AppointableCharacter = {
  profile_id: string;
  given_name: string;
  surname: string;
};

type BudgetAccount = {
  id: string;
  code: string;
  name: string;
  category: string;
  balance: number | string;
  is_active: boolean;
};

type BudgetTransaction = {
  id: string;
  account_id: string;
  turn_id: string;
  transaction_type: string;
  amount: number | string;
  description: string;
  created_at: string;
};

type GovernmentBill = {
  id: string;
  title: string;
  summary: string;
  full_text: string | null;
  status: string;
  bill_number: string | null;
  bill_type: string | null;
  bill_type_label: string | null;
  process_track: string | null;
  legislative_round: number;
  created_at: string;
  current_house: string;
  origin_house: string;
  policy_domain: string | null;
  impact_strength: number;
  veto_override_result: string | null;
};

type BillStageVote = {
  bill_id: string;
  stage: string;
  profile_id: string;
  vote: string;
};

type HousePresidentElection = {
  id: string;
  house_code: string;
  legislature_number: number;
  status: string;
  opened_by: string;
  winner_profile_id: string | null;
  term_start_turn: number | null;
  term_end_turn: number | null;
  created_at: string;
};

type HousePresidency = {
  institution_code: string;
  office_code: string;
  occupant_profile_id: string | null;
  occupant_name: string | null;
  start_turn: number | null;
  end_turn: number | null;
};

type HousePresidentCandidate = {
  election_id: string;
  profile_id: string;
};

type HousePresidentVote = {
  election_id: string;
};

type HousePresidentResult = {
  election_id: string;
  candidate_profile_id: string | null;
  votes_received: number;
};

type PublicProfile = {
  id: string;
  display_name: string;
};

type JudicialCase = {
  id: string;
  case_number: number;
  case_type: string;
  court_code: string;
  title: string;
  respondent: string;
  facts: string;
  requested_relief: string;
  status: string;
  outcome: string | null;
  decision_reason: string | null;
  filed_by: string;
};

type Law = {
  id: string;
  law_number: string;
  title: string;
  full_text: string;
  created_at: string;
};

const routeFor: Record<Branch, string> = {
  executive: "/governo/executivo",
  legislative: "/governo/legislativo",
  judiciary: "/governo/judiciario",
};

const policyDomains = [
  ["economy", "Economia"],
  ["fiscal", "Fiscal"],
  ["health", "Saúde"],
  ["education", "Educação"],
  ["security", "Segurança"],
  ["social", "Social"],
  ["administration", "Administração"],
] as const;

function actionError(
  error: { message?: string } | null,
  fallback: string
) {
  const message = error?.message?.trim();
  if (
    message?.toLowerCase().includes("schema cache") ||
    message?.toLowerCase().includes("could not find the function")
  ) {
    return "O motor institucional ainda não está disponível. Confira e aplique as migrações institucionais pendentes no Supabase, incluindo 20261207223000.";
  }
  return message || fallback;
}

function labelForDomain(domain: string | null) {
  return policyDomains.find(([value]) => value === domain)?.[1] ?? domain ?? "—";
}

function labelForHouse(house: string) {
  if (house === "chamber") return "Câmara dos Deputados";
  if (house === "senate") return "Senado Federal";
  if (house === "joint") return "Congresso Nacional · sessão conjunta";
  return "Presidência da República";
}

function labelForBillStatus(status: string, vetoResult: string | null) {
  if (status === "draft") return "Minuta preexistente";
  if (status === "introduced") return "Protocolado";
  if (status === "committee") return "Comissão";
  if (status === "plenary") return "Em votação";
  if (status === "approved") return "Aguardando decisão presidencial";
  if (status === "rejected") return "Rejeitado";
  if (status === "enacted") return "Ato promulgado";
  if (status === "vetoed" && vetoResult === "pending") return "Veto · análise do Congresso";
  if (status === "vetoed" && vetoResult === "sustained") return "Veto mantido";
  if (status === "vetoed") return "Vetado";
  return status;
}

function labelForProcessTrack(track: string | null) {
  if (track === "presidential") return "Sanção ou veto presidencial";
  if (track === "constitutional_amendment") return "PEC · dois turnos por Casa e 3/5";
  if (track === "congressional") return "Decreto legislativo · promulgação pelo Congresso";
  if (track === "chamber_resolution") return "Resolução da Câmara";
  if (track === "senate_resolution") return "Resolução do Senado";
  return "Rito anterior à classificação";
}

function labelForActType(type: string) {
  if (type === "decree") return "Decreto presidencial";
  if (type === "ministerial_order") return "Portaria ministerial";
  return "Ato administrativo";
}

function labelForOutcome(outcome: string | null) {
  if (outcome === "granted") return "Pedido acolhido";
  if (outcome === "denied") return "Pedido negado";
  if (outcome === "partial") return "Pedido parcialmente acolhido";
  if (outcome === "dismissed") return "Processo encerrado sem análise do mérito";
  return "Pendente";
}

function formatCurrency(amount: number | string) {
  const rawAmount = typeof amount === "number" ? amount.toFixed(2) : amount;
  const [whole, fraction = "00"] = rawAmount.split(".");
  const sign = whole.startsWith("-") ? "-" : "";
  const digits = sign ? whole.slice(1) : whole;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}R$ ${grouped},${fraction.padEnd(2, "0").slice(0, 2)}`;
}

export default async function GovernmentBranchPage({
  params,
  searchParams,
}: {
  params: Promise<{ branch: string }>;
  searchParams: Promise<{ erro?: string; ok?: string }>;
}) {
  await connection();
  const { branch: branchParam } = await params;
  const branch = branchBySlug[branchParam];
  if (!branch) notFound();

  const power = powers[branch];
  const query = await searchParams;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;

  const { data: governmentData, error: governmentError } = await supabase
    .from("public_government")
    .select("*")
    .eq("government_branch", branch)
    .order("institution_name")
    .order("office_title");
  let offices = (governmentData ?? []) as Office[];

  if (branch === "judiciary") {
    const { data: electoralData } = await supabase
      .from("public_government")
      .select("*")
      .eq("institution_code", "electoral_court")
      .order("office_title");
    offices = [
      ...offices,
      ...((electoralData ?? []) as Office[]).filter(
        (office) => !offices.some((existing) => existing.office_code === office.office_code)
      ),
    ];
  }

  let currentPresidencies: HousePresidency[] = [];
  let presidencyViewError: { message: string } | null = null;
  if (branch === "legislative") {
    const { data: presidencyData, error } = await supabase
      .from("public_house_presidencies")
      .select("institution_code, office_code, occupant_profile_id, occupant_name, start_turn, end_turn");
    currentPresidencies = (presidencyData ?? []) as HousePresidency[];
    presidencyViewError = error;
  }
  if (branch === "legislative") {
    offices = offices.map((office) => {
      const current = currentPresidencies.find(
        (presidency) => presidency.office_code === office.office_code
      );
      return current
        ? {
            ...office,
            occupant_name: current.occupant_name,
            mandate_status: current.occupant_profile_id ? "active" : null,
            start_turn: current.start_turn,
            end_turn: current.end_turn,
          }
        : office;
    });
  }

  const { data: openTurn } = await supabase
    .from("turns")
    .select("id, turn_number, simulated_year, simulated_month")
    .eq("status", "open")
    .order("turn_number", { ascending: false })
    .limit(1)
    .maybeSingle();

  const [{ data: actData, error: actsError }, { data: billData, error: billsError },
    { data: voteData, error: votesError }, { data: caseData, error: casesError },
    { data: lawData, error: lawsError }] = await Promise.all([
    branch === "executive"
      ? supabase
          .from("executive_acts")
          .select("id, act_number, act_type, title, summary, full_text, policy_domain, impact_direction, impact_strength, status, created_at")
          .order("created_at", { ascending: false })
          .limit(30)
      : Promise.resolve({ data: [], error: null }),
    branch === "legislative"
      ? supabase
          .from("bills")
          .select("id, title, summary, full_text, status, bill_number, bill_type, bill_type_label, process_track, legislative_round, created_at, current_house, origin_house, policy_domain, impact_strength, veto_override_result")
          .order("created_at", { ascending: false })
          .limit(30)
      : Promise.resolve({ data: [], error: null }),
    branch === "legislative"
      ? supabase
          .from("bill_stage_votes")
          .select("bill_id, stage, profile_id, vote")
      : Promise.resolve({ data: [], error: null }),
    branch === "judiciary"
      ? supabase
          .from("judicial_cases")
          .select("id, case_number, case_type, court_code, title, respondent, facts, requested_relief, status, outcome, decision_reason, filed_by")
          .order("created_at", { ascending: false })
          .limit(30)
      : Promise.resolve({ data: [], error: null }),
    branch === "judiciary"
      ? supabase
          .from("laws")
          .select("id, law_number, title, full_text, created_at")
          .eq("is_active", true)
          .order("created_at", { ascending: false })
          .limit(20)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const [
    { data: cabinetData, error: cabinetError },
    { data: characterData, error: characterError },
    { data: ministerOfficeData, error: ministerOfficeError },
  ] = await Promise.all([
    branch === "executive"
      ? supabase
          .from("public_executive_cabinet")
          .select("appointment_id, mandate_id, profile_id, display_name, portfolio, appointed_turn, dismissed_turn, mandate_status, is_current")
          .order("appointed_turn", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    branch === "executive" && user
      ? supabase
          .from("public_characters")
          .select("profile_id, given_name, surname")
          .order("surname")
      : Promise.resolve({ data: [], error: null }),
    branch === "executive" && user
      ? supabase
          .from("offices")
          .select("seats")
          .eq("code", "minister")
          .eq("is_active", true)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  const cabinet = (cabinetData ?? []) as CabinetMember[];
  const characters = (characterData ?? []) as AppointableCharacter[];

  const [
    { data: budgetAccountData, error: budgetAccountsError },
    { data: budgetTransactionData, error: budgetTransactionsError },
  ] = await Promise.all([
    branch === "executive" && user
      ? supabase
          .from("budget_accounts")
          .select("id, code, name, category, balance, is_active")
          .order("category")
          .order("name")
      : Promise.resolve({ data: [], error: null }),
    branch === "executive" && user
      ? supabase
          .from("budget_transactions")
          .select("id, account_id, turn_id, transaction_type, amount, description, created_at")
          .order("created_at", { ascending: false })
          .limit(12)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const budgetAccounts = (budgetAccountData ?? []) as BudgetAccount[];
  const budgetTransactions = (budgetTransactionData ?? []) as BudgetTransaction[];
  const budgetAccountById = new Map(budgetAccounts.map((account) => [account.id, account]));
  const budgetError = budgetAccountsError ?? budgetTransactionsError;
  const cabinetSetupError = cabinetError ?? ministerOfficeError;

  const { data: electionData, error: leadershipError } = branch === "legislative" && user
    ? await supabase
        .from("house_president_elections")
        .select("id, house_code, legislature_number, status, opened_by, winner_profile_id, term_start_turn, term_end_turn, created_at")
        .order("created_at", { ascending: false })
        .limit(12)
    : { data: [], error: null };
  const houseElections = (electionData ?? []) as HousePresidentElection[];
  const electionIds = houseElections.map((election) => election.id);
  let houseCandidates: HousePresidentCandidate[] = [];
  let houseResults: HousePresidentResult[] = [];
  let ownHouseVotes: HousePresidentVote[] = [];
  if (branch === "legislative" && electionIds.length && user) {
    const [candidateQuery, resultQuery, ownVoteQuery] = await Promise.all([
      supabase
        .from("house_president_candidates")
        .select("election_id, profile_id")
        .in("election_id", electionIds),
      supabase
        .from("public_house_president_results")
        .select("election_id, candidate_profile_id, votes_received")
        .in("election_id", electionIds),
      supabase
        .from("house_president_votes")
        .select("election_id")
        .eq("voter_profile_id", user.id)
        .in("election_id", electionIds),
    ]);
    houseCandidates = (candidateQuery.data ?? []) as HousePresidentCandidate[];
    houseResults = (resultQuery.data ?? []) as HousePresidentResult[];
    ownHouseVotes = (ownVoteQuery.data ?? []) as HousePresidentVote[];
  }
  const candidateProfileIds = [...new Set(houseCandidates.map((candidate) => candidate.profile_id))];
  const { data: candidateProfileData } = candidateProfileIds.length
    ? await supabase
        .from("public_profiles")
        .select("id, display_name")
        .in("id", candidateProfileIds)
    : { data: [] };
  const candidateProfiles = (candidateProfileData ?? []) as PublicProfile[];

  const acts = (actData ?? []) as GovernmentAct[];
  const bills = (billData ?? []) as GovernmentBill[];
  const votes = (voteData ?? []) as BillStageVote[];
  const cases = (caseData ?? []) as JudicialCase[];
  const laws = (lawData ?? []) as Law[];

  const mandateCodes =
    branch === "executive"
      ? [
          ["presidency", "president"],
          ["federal_cabinet", "minister"],
        ]
      : branch === "legislative"
        ? [
            ["chamber", "federal_deputy"],
            ["chamber", "chamber_president"],
            ["senate", "senator"],
            ["senate", "senate_president"],
            ["presidency", "president"],
          ]
        : [
            ["supreme_court", "supreme_judge"],
            ["electoral_court", "electoral_judge"],
          ];

  const mandateChecks = user
    ? await Promise.all(
        mandateCodes.map(([institution, office]) =>
          supabase.rpc("has_current_mandate", {
            p_institution_code: institution,
            p_office_code: office,
          })
        )
      )
    : [];
  const mandateError = mandateChecks.find((result) => result.error)?.error ?? null;
  const hasMandate = (institution: string, office: string) => {
    const index = mandateCodes.findIndex(
      ([candidateInstitution, candidateOffice]) =>
        candidateInstitution === institution && candidateOffice === office
    );
    return index >= 0 && mandateChecks[index]?.data === true;
  };
  const hasPresidentMandate = hasMandate("presidency", "president");
  const hasMinisterMandate = hasMandate("federal_cabinet", "minister");
  const hasDeputyMandate = hasMandate("chamber", "federal_deputy");
  const hasChamberPresidentMandate = hasMandate("chamber", "chamber_president");
  const hasSenatorMandate = hasMandate("senate", "senator");
  const hasSenatePresidentMandate = hasMandate("senate", "senate_president");
  const hasSupremeJudgeMandate = hasMandate("supreme_court", "supreme_judge");
  const hasElectoralJudgeMandate = hasMandate("electoral_court", "electoral_judge");
  const currentCabinet = cabinet.filter((member) => member.is_current);
  const currentMinisterIds = new Set(currentCabinet.map((member) => member.profile_id));
  const appointableCharacters = characters.filter(
    (character) => character.profile_id !== user?.id && !currentMinisterIds.has(character.profile_id)
  );
  const ministerSeatLimit = ministerOfficeData?.seats ?? 0;
  const availableMinisterSeats = Math.max(0, ministerSeatLimit - currentCabinet.length);

  async function submitExecutiveAct(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error } = await client.rpc("create_executive_act", {
      p_act_type: String(formData.get("act_type") ?? ""),
      p_title: String(formData.get("title") ?? "").trim(),
      p_summary: String(formData.get("summary") ?? "").trim(),
      p_full_text: String(formData.get("full_text") ?? "").trim(),
      p_policy_domain: String(formData.get("policy_domain") ?? ""),
      p_direction: String(formData.get("direction") ?? ""),
      p_strength: Number(formData.get("strength") ?? 1),
    });
    if (error) {
      redirect(`/governo/executivo?erro=${encodeURIComponent(actionError(error, "Não foi possível protocolar o ato."))}`);
    }

    revalidatePath("/governo/executivo");
    redirect("/governo/executivo?ok=ato-protocolado");
  }

  async function signExecutiveAct(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error } = await client.rpc("sign_executive_act", {
      p_act_id: String(formData.get("act_id") ?? ""),
    });
    if (error) {
      redirect(`/governo/executivo?erro=${encodeURIComponent(actionError(error, "Não foi possível assinar e publicar o ato."))}`);
    }

    revalidatePath("/governo/executivo");
    revalidatePath("/diario-oficial");
    redirect("/governo/executivo?ok=ato-publicado");
  }

  async function appointMinister(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error } = await client.rpc("appoint_federal_minister", {
      p_profile_id: String(formData.get("profile_id") ?? ""),
      p_portfolio: String(formData.get("portfolio") ?? "").trim(),
    });
    if (error) {
      redirect(`/governo/executivo?erro=${encodeURIComponent(actionError(error, "Não foi possível nomear o ministro."))}`);
    }

    revalidatePath("/governo/executivo");
    revalidatePath("/governo");
    revalidatePath("/diario-oficial");
    redirect("/governo/executivo?ok=ministro-nomeado");
  }

  async function dismissMinister(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error } = await client.rpc("dismiss_federal_minister", {
      p_appointment_id: String(formData.get("appointment_id") ?? ""),
      p_reason: String(formData.get("reason") ?? "").trim(),
    });
    if (error) {
      redirect(`/governo/executivo?erro=${encodeURIComponent(actionError(error, "Não foi possível exonerar o ministro."))}`);
    }

    revalidatePath("/governo/executivo");
    revalidatePath("/governo");
    revalidatePath("/diario-oficial");
    redirect("/governo/executivo?ok=ministro-exonerado");
  }

  async function introducePresidentialBill(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error } = await client.rpc("introduce_presidential_bill", {
      p_title: String(formData.get("title") ?? "").trim(),
      p_summary: String(formData.get("summary") ?? "").trim(),
      p_full_text: String(formData.get("full_text") ?? "").trim(),
      p_policy_domain: String(formData.get("policy_domain") ?? ""),
      p_direction: String(formData.get("direction") ?? ""),
      p_strength: Number(formData.get("strength") ?? 1),
      p_bill_type: String(formData.get("bill_type") ?? ""),
    });
    if (error) {
      redirect(`/governo/executivo?erro=${encodeURIComponent(actionError(error, "Não foi possível protocolar a proposta do Governo."))}`);
    }

    revalidatePath("/governo/executivo");
    revalidatePath("/governo/legislativo");
    redirect("/governo/executivo?ok=proposicao-governo-protocolada");
  }

  async function submitBill(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error } = await client.rpc("introduce_typed_government_bill", {
      p_title: String(formData.get("title") ?? "").trim(),
      p_summary: String(formData.get("summary") ?? "").trim(),
      p_full_text: String(formData.get("full_text") ?? "").trim(),
      p_origin_house: String(formData.get("origin_house") ?? ""),
      p_policy_domain: String(formData.get("policy_domain") ?? ""),
      p_direction: String(formData.get("direction") ?? ""),
      p_strength: Number(formData.get("strength") ?? 1),
      p_bill_type: String(formData.get("bill_type") ?? ""),
      p_custom_type: String(formData.get("custom_type") ?? "").trim(),
      p_custom_track: String(formData.get("custom_track") ?? ""),
    });
    if (error) {
      redirect(`/governo/legislativo?erro=${encodeURIComponent(actionError(error, "Não foi possível protocolar o projeto."))}`);
    }

    revalidatePath("/governo/legislativo");
    redirect("/governo/legislativo?ok=projeto-protocolado");
  }

  async function startHousePresidentElection(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error } = await client.rpc("start_house_president_election", {
      p_house_code: String(formData.get("house_code") ?? ""),
    });
    if (error) {
      redirect(`/governo/legislativo?erro=${encodeURIComponent(actionError(error, "Não foi possível iniciar a eleição interna."))}`);
    }

    revalidatePath("/governo/legislativo");
    redirect("/governo/legislativo?ok=eleicao-iniciada");
  }

  async function nominateForHousePresident(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error } = await client.rpc("nominate_house_president_candidate", {
      p_election_id: String(formData.get("election_id") ?? ""),
    });
    if (error) {
      redirect(`/governo/legislativo?erro=${encodeURIComponent(actionError(error, "Não foi possível registrar a candidatura."))}`);
    }

    revalidatePath("/governo/legislativo");
    redirect("/governo/legislativo?ok=candidatura-registrada");
  }

  async function voteForHousePresident(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error } = await client.rpc("vote_house_president_candidate", {
      p_election_id: String(formData.get("election_id") ?? ""),
      p_candidate_profile_id: String(formData.get("candidate_profile_id") ?? ""),
    });
    if (error) {
      redirect(`/governo/legislativo?erro=${encodeURIComponent(actionError(error, "Não foi possível registrar o voto para a Presidência da Casa."))}`);
    }

    revalidatePath("/governo/legislativo");
    revalidatePath("/diario-oficial");
    redirect("/governo/legislativo?ok=voto-presidencia-registrado");
  }

  async function cancelHousePresidentElection(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error } = await client.rpc("cancel_house_president_election", {
      p_election_id: String(formData.get("election_id") ?? ""),
    });
    if (error) {
      redirect(`/governo/legislativo?erro=${encodeURIComponent(actionError(error, "Não foi possível cancelar a eleição."))}`);
    }

    revalidatePath("/governo/legislativo");
    redirect("/governo/legislativo?ok=eleicao-cancelada");
  }

  async function advanceBill(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error } = await client.rpc("advance_legislative_bill", {
      p_bill_id: String(formData.get("bill_id") ?? ""),
      p_next_stage: String(formData.get("next_stage") ?? ""),
    });
    if (error) {
      redirect(`/governo/legislativo?erro=${encodeURIComponent(actionError(error, "Não foi possível avançar a tramitação."))}`);
    }

    revalidatePath("/governo/legislativo");
    redirect("/governo/legislativo?ok=etapa-avancada");
  }

  async function voteOnBill(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error } = await client.rpc("cast_legislative_vote", {
      p_bill_id: String(formData.get("bill_id") ?? ""),
      p_vote: String(formData.get("vote") ?? ""),
    });
    if (error) {
      redirect(`/governo/legislativo?erro=${encodeURIComponent(actionError(error, "Não foi possível registrar o voto."))}`);
    }

    revalidatePath("/governo/legislativo");
    redirect("/governo/legislativo?ok=voto-registrado");
  }

  async function decideBill(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error } = await client.rpc("decide_government_bill", {
      p_bill_id: String(formData.get("bill_id") ?? ""),
      p_decision: String(formData.get("decision") ?? ""),
      p_reason: String(formData.get("reason") ?? "").trim(),
    });
    if (error) {
      redirect(`/governo/legislativo?erro=${encodeURIComponent(actionError(error, "Não foi possível registrar a decisão presidencial."))}`);
    }

    revalidatePath("/governo/legislativo");
    revalidatePath("/diario-oficial");
    redirect("/governo/legislativo?ok=decisao-registrada");
  }

  async function fileCase(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error } = await client.rpc("file_judicial_case", {
      p_case_type: String(formData.get("case_type") ?? ""),
      p_title: String(formData.get("title") ?? "").trim(),
      p_respondent: String(formData.get("respondent") ?? "").trim(),
      p_facts: String(formData.get("facts") ?? "").trim(),
      p_requested_relief: String(formData.get("requested_relief") ?? "").trim(),
    });
    if (error) {
      redirect(`/governo/judiciario?erro=${encodeURIComponent(actionError(error, "Não foi possível protocolar o processo."))}`);
    }

    revalidatePath("/governo/judiciario");
    redirect("/governo/judiciario?ok=processo-protocolado");
  }

  async function decideCase(formData: FormData) {
    "use server";
    const client = await createClient();
    const { data: currentAuth } = await client.auth.getUser();
    if (!currentAuth.user) redirect("/login");

    const { error } = await client.rpc("decide_judicial_case", {
      p_case_id: String(formData.get("case_id") ?? ""),
      p_outcome: String(formData.get("outcome") ?? ""),
      p_reason: String(formData.get("reason") ?? "").trim(),
    });
    if (error) {
      redirect(`/governo/judiciario?erro=${encodeURIComponent(actionError(error, "Não foi possível registrar a decisão judicial."))}`);
    }

    revalidatePath("/governo/judiciario");
    revalidatePath("/diario-oficial");
    redirect("/governo/judiciario?ok=decisao-publicada");
  }

  const successMessages: Record<string, string> = {
    "ato-protocolado": "Ato criado como minuta. A publicação depende de assinatura competente.",
    "ato-publicado": "Ato assinado e publicado no Diário Oficial simulado.",
    "ministro-nomeado": "Nomeação registrada; mandato ministerial e ato publicado no Diário Oficial simulado.",
    "ministro-exonerado": "Exoneração registrada; mandato encerrado e ato publicado no Diário Oficial simulado.",
    "proposicao-governo-protocolada": "Proposição presidencial protocolada na Câmara para tramitação legislativa.",
    "projeto-protocolado": "Proposição protocolada na casa de origem selecionada.",
    "eleicao-iniciada": "Eleição interna da Presidência da Casa iniciada.",
    "candidatura-registrada": "Candidatura registrada. A reeleição consecutiva na mesma legislatura é bloqueada pelo motor.",
    "voto-presidencia-registrado": "Voto registrado. A apuração é divulgada ao término da eleição.",
    "eleicao-cancelada": "Eleição interna cancelada.",
    "etapa-avancada": "Etapa legislativa atualizada.",
    "voto-registrado": "Voto registrado. O resultado depende do quórum da simulação.",
    "decisao-registrada": "Decisão presidencial registrada; veja o Diário Oficial simulado.",
    "processo-protocolado": "Processo protocolado no tribunal existente competente.",
    "decisao-publicada": "Decisão judicial registrada e publicada no Diário Oficial simulado.",
  };

  const uniqueInstitutions = new Set(
    offices.map((office) => office.institution_code)
  ).size;
  const filledOffices = offices.filter((office) => office.occupant_name).length;
  const canAdvanceCurrentBill = (bill: GovernmentBill) =>
    bill.current_house === "chamber"
      ? hasChamberPresidentMandate
      : bill.current_house === "senate" && hasSenatePresidentMandate;
  const canSignAct = (actType: string) =>
    (actType === "decree" && hasPresidentMandate) ||
    (actType === "ministerial_order" && hasMinisterMandate) ||
    (actType === "administrative_act" && (hasPresidentMandate || hasMinisterMandate));
  const houseLeadershipPanels = (["chamber", "senate"] as const).map((house) => {
    const officeCode = house === "chamber" ? "chamber_president" : "senate_president";
    const leader = offices.find((office) => office.office_code === officeCode);
    const election = houseElections.find((item) => item.house_code === house);
    const candidates = election
      ? houseCandidates.filter((candidate) => candidate.election_id === election.id)
      : [];
    const results = election
      ? houseResults.filter((result) => result.election_id === election.id)
      : [];
    const memberMandate = house === "chamber" ? hasDeputyMandate : hasSenatorMandate;
    const chairMandate = house === "chamber"
      ? hasChamberPresidentMandate
      : hasSenatePresidentMandate;
    const userIsCandidate = Boolean(
      user && candidates.some((candidate) => candidate.profile_id === user.id)
    );
    const userVoted = Boolean(
      user && election && ownHouseVotes.some((vote) => vote.election_id === election.id)
    );
    return {
      house,
      officeCode,
      leader,
      election,
      candidates,
      results,
      memberMandate,
      chairMandate,
      userIsCandidate,
      userVoted,
    };
  });

  return (
    <div>
      <section className="mb-8 border-b border-white/10 pb-8">
        <p className="page-eyebrow">INSTITUIÇÕES · REPÚBLICA FEDERATIVA</p>
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <h1 className="page-title">{power.name}</h1>
            <p className="page-description">{power.description}</p>
          </div>
          <span className="power-turn-badge">
            {openTurn
              ? `TURNO ${String(openTurn.turn_number).padStart(2, "0")} · ${openTurn.simulated_month}/${openTurn.simulated_year}`
              : "SEM TURNO ABERTO"}
          </span>
        </div>
      </section>

      <nav className="module-tabs" aria-label="Poderes da República">
        {(Object.entries(powers) as [Branch, (typeof powers)[Branch]][]).map(
          ([key, value]) => (
            <Link
              key={key}
              href={routeFor[key]}
              className={branch === key ? "active" : ""}
              aria-current={branch === key ? "page" : undefined}
            >
              {value.shortName}
            </Link>
          )
        )}
        <Link href="/governo">Visão geral</Link>
        <Link href="/diario-oficial">Diário Oficial</Link>
      </nav>

      {query.erro && (
        <div className="form-feedback form-feedback-error" role="alert">
          {query.erro}
        </div>
      )}
      {query.ok && successMessages[query.ok] && (
        <div className="form-feedback form-feedback-success" role="status">
          {successMessages[query.ok]}
        </div>
      )}

      {governmentError ? (
        <section className="form-feedback form-feedback-error" role="alert">
          Não foi possível consultar a composição institucional no Supabase.
        </section>
      ) : (
        <>
          <section className="mb-7 grid gap-3 sm:grid-cols-3">
            <article className="power-stat-card">
              <span>Instituições existentes</span>
              <strong>{uniqueInstitutions}</strong>
            </article>
            <article className="power-stat-card">
              <span>Cargos na estrutura</span>
              <strong>{offices.length}</strong>
            </article>
            <article className="power-stat-card">
              <span>Cargos ocupados</span>
              <strong>{filledOffices}</strong>
            </article>
          </section>

          <section className="mb-9">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="page-eyebrow">ESTRUTURA INSTITUCIONAL</p>
                <h2 className="section-heading mb-0">{power.shortName} federal</h2>
              </div>
              <Link className="power-text-link" href="/governo">
                Todos os poderes →
              </Link>
            </div>

            {offices.length ? (
              <div className="power-office-grid">
                {offices.map((office) => (
                  <article className="power-office-card" key={`${office.institution_code}-${office.office_code}`}>
                    <span className="power-office-index">{power.icon}</span>
                    <div className="min-w-0">
                      <p className="power-office-institution">{office.institution_name}</p>
                      <h3>{office.office_title}</h3>
                      <p className="power-office-holder">
                        {office.occupant_name ?? "Cargo sem ocupante cadastrado"}
                      </p>
                    </div>
                    <span className="power-office-tag">
                      {office.occupant_name ? "OCUPADO" : "VAGO"}
                    </span>
                  </article>
                ))}
              </div>
            ) : (
              <section className="power-empty">
                A base não retornou instituições para este poder.
              </section>
            )}
          </section>
        </>
      )}

      {mandateError && (
        <div className="form-feedback form-feedback-error" role="alert">
          Não foi possível verificar os mandatos ativos. As ações institucionais foram bloqueadas.
          Aplique a migração 20261207210000 se ela ainda estiver pendente.
        </div>
      )}

      {branch === "executive" && (
        <section className="power-interaction-card">
          <div className="power-section-heading">
            <div>
              <p className="page-eyebrow">TESOURO E EXECUÇÃO FINANCEIRA</p>
              <h2>Contas e lançamentos cadastrados</h2>
              <p>
                Consulta os saldos e lançamentos já existentes no banco, sem
                presumir orçamento, receita ou dívida que ainda não tenham sido
                cadastrados.
              </p>
            </div>
          </div>

          {!user ? (
            <p className="power-inline-notice">Entre para consultar o livro-caixa da simulação.</p>
          ) : budgetError ? (
            <p className="power-inline-notice" role="alert">
              Não foi possível consultar as contas e os lançamentos do orçamento.
            </p>
          ) : budgetAccounts.length ? (
            <div className="power-record-list">
              {budgetAccounts.map((account) => (
                <article className="power-record" key={account.id}>
                  <div className="power-record-content">
                    <span>{account.code} · {account.category}{account.is_active ? "" : " · INATIVA"}</span>
                    <h3>{account.name}</h3>
                  </div>
                  <strong className="power-office-tag">{formatCurrency(account.balance)}</strong>
                </article>
              ))}
            </div>
          ) : (
            <p className="power-inline-notice">
              Nenhuma conta orçamentária foi cadastrada. O CIVITAS não cria saldo
              inicial fictício; os valores precisam vir de dados definidos pela administração.
            </p>
          )}

          {budgetTransactions.length > 0 && (
            <div className="power-record-list">
              <h3 className="power-form-title">Lançamentos recentes</h3>
              {budgetTransactions.map((transaction) => {
                const account = budgetAccountById.get(transaction.account_id);
                const transactionType = transaction.transaction_type === "revenue"
                  ? "Receita"
                  : transaction.transaction_type === "expense"
                    ? "Despesa"
                    : transaction.transaction_type === "transfer"
                      ? "Transferência"
                      : "Ajuste";
                return (
                  <article className="power-record" key={transaction.id}>
                    <div className="power-record-content">
                      <span>{transactionType} · {account?.code ?? "CONTA"}</span>
                      <h3>{transaction.description}</h3>
                      <p>{account?.name ?? "Conta não disponível"}</p>
                    </div>
                    <strong className="power-office-tag">{formatCurrency(transaction.amount)}</strong>
                  </article>
                );
              })}
            </div>
          )}

          <p className="power-inline-notice">
            Este painel é somente leitura: o esquema atual não possui dotação
            aprovada por lei nem regras de execução financeira suficientes para
            autorizar despesas sem inventar valores ou base legal.
          </p>
        </section>
      )}

      {branch === "executive" && (
        <section className="power-interaction-card">
          <div className="power-section-heading">
            <div>
              <p className="page-eyebrow">FORMAÇÃO DO GOVERNO</p>
              <h2>Conselho de Ministros</h2>
              <p>
                Nomeações e exonerações dependem de mandato presidencial ativo,
                turno aberto e vaga ministerial. Cada mudança fica auditada e é
                publicada no Diário Oficial da simulação.
              </p>
            </div>
            <span className="power-office-tag">
              {currentCabinet.length}/{ministerSeatLimit || "—"} pastas ocupadas
            </span>
          </div>

          {cabinetSetupError ? (
            <p className="power-inline-notice" role="alert">
              O registro do Conselho de Ministros ainda não está disponível.
              Aplique a migração 20261207223000 no Supabase.
            </p>
          ) : currentCabinet.length ? (
            <div className="power-record-list">
              {currentCabinet.map((minister) => (
                <article className="power-record power-record-column" key={minister.mandate_id}>
                  <div className="power-record-content">
                    <span>MINISTRO DE ESTADO · TURNO DE INÍCIO {minister.appointed_turn ?? "—"}</span>
                    <h3>{minister.display_name}</h3>
                    <p>{minister.portfolio}</p>
                  </div>
                  {user && hasPresidentMandate && openTurn && !mandateError && minister.appointment_id ? (
                    <form action={dismissMinister} className="power-decision-form">
                      <input type="hidden" name="appointment_id" value={minister.appointment_id} />
                      <label className="form-field">
                        <span>Justificativa de exoneração · mínimo 20 caracteres</span>
                        <textarea name="reason" required minLength={20} maxLength={2000} />
                      </label>
                      <button className="secondary-button" type="submit">Exonerar ministro</button>
                    </form>
                  ) : minister.appointment_id === null ? (
                    <p className="power-record-meta">
                      Mandato anterior ao fluxo de nomeações; sem ficha de exoneração neste painel.
                    </p>
                  ) : null}
                </article>
              ))}
            </div>
          ) : (
            <p className="power-inline-notice">Ainda não há ministros com mandato vigente.</p>
          )}

          {cabinet.filter((member) => !member.is_current).length > 0 && (
            <details className="power-record-details">
              <summary>Histórico de ministros</summary>
              <div className="power-record-list">
                {cabinet
                  .filter((member) => !member.is_current)
                  .slice(0, 12)
                  .map((minister) => (
                    <article className="power-record power-record-column" key={minister.mandate_id}>
                      <div className="power-record-content">
                        <span>MANDATO ENCERRADO · TURNOS {minister.appointed_turn ?? "—"}–{minister.dismissed_turn ?? "—"}</span>
                        <h3>{minister.display_name}</h3>
                        <p>{minister.portfolio}</p>
                      </div>
                    </article>
                  ))}
              </div>
            </details>
          )}

          {user && hasPresidentMandate && openTurn && !mandateError && !cabinetSetupError ? (
            characterError ? (
              <p className="power-inline-notice" role="alert">
                Não foi possível consultar os personagens disponíveis para nomeação.
              </p>
            ) : availableMinisterSeats === 0 ? (
              ministerSeatLimit === 0 ? (
                <p className="power-inline-notice" role="alert">
                  O cargo de Ministro de Estado não está configurado entre as instituições ativas.
                </p>
              ) : (
                <p className="power-inline-notice">
                  Todos os assentos ministeriais cadastrados estão ocupados.
                </p>
              )
            ) : appointableCharacters.length === 0 ? (
              <p className="power-inline-notice">
                Não há outros personagens cadastrados disponíveis para nomeação.
              </p>
            ) : (
              <form action={appointMinister} className="module-action-form power-bill-form">
                <h3 className="power-form-title">Nomear Ministro de Estado</h3>
                <label className="form-field">
                  <span>Personagem</span>
                  <select name="profile_id" required defaultValue="">
                    <option value="" disabled>Selecione um personagem</option>
                    {appointableCharacters.map((character) => (
                      <option key={character.profile_id} value={character.profile_id}>
                        {character.given_name} {character.surname}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  <span>Pasta ministerial</span>
                  <input name="portfolio" required minLength={2} maxLength={80} placeholder="Nome da pasta na simulação" />
                </label>
                <p className="power-inline-notice">
                  O motor exige personagem cadastrado e idade mínima de 21 anos na data RPG.
                  A quantidade de nomeações respeita os assentos disponíveis em offices;
                  o exercício de direitos políticos ainda não tem campo próprio no perfil.
                </p>
                <button className="primary-button" type="submit">Nomear e publicar</button>
              </form>
            )
          ) : user && hasPresidentMandate && !openTurn ? (
            <p className="power-inline-notice">É necessário um turno aberto para alterar o gabinete.</p>
          ) : null}
        </section>
      )}

      {branch === "executive" && (
        <section className="power-interaction-card">
          <div className="power-section-heading">
            <div>
              <p className="page-eyebrow">AGENDA LEGISLATIVA DO GOVERNO</p>
              <h2>Proposições de iniciativa presidencial</h2>
              <p>
                A Presidência pode iniciar projetos de lei, lei complementar e
                emenda constitucional. A tramitação começa na Câmara e segue
                as etapas e votações legislativas já configuradas.
              </p>
            </div>
            <Link className="primary-button" href="/governo/legislativo">
              Acompanhar tramitação
            </Link>
          </div>

          {user && hasPresidentMandate && openTurn && !mandateError ? (
            <form action={introducePresidentialBill} className="module-action-form power-bill-form">
              <h3 className="power-form-title">Protocolar proposta do Governo</h3>
              <div className="power-form-grid">
                <label className="form-field">
                  <span>Tipo</span>
                  <select name="bill_type" required defaultValue="PL">
                    <option value="PL">Projeto de Lei (PL)</option>
                    <option value="PLP">Projeto de Lei Complementar (PLP)</option>
                    <option value="PEC">Proposta de Emenda à Constituição (PEC)</option>
                  </select>
                </label>
                <label className="form-field">
                  <span>Área de política pública</span>
                  <select name="policy_domain" required defaultValue="administration">
                    {policyDomains.map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  <span>Direção estimada</span>
                  <select name="direction" required defaultValue="improve">
                    <option value="improve">Melhoria pretendida</option>
                    <option value="worsen">Deterioração pretendida</option>
                  </select>
                </label>
              </div>
              <label className="form-field">
                <span>Título</span>
                <input name="title" required minLength={3} maxLength={180} />
              </label>
              <label className="form-field">
                <span>Ementa</span>
                <textarea name="summary" required minLength={1} maxLength={2000} />
              </label>
              <label className="form-field">
                <span>Texto integral da proposta</span>
                <textarea name="full_text" required minLength={1} maxLength={20000} rows={7} />
              </label>
              <label className="form-field">
                <span>Intensidade abstrata para o motor da simulação</span>
                <select name="strength" required defaultValue="1">
                  <option value="1">1 · limitada</option>
                  <option value="2">2 · moderada</option>
                  <option value="3">3 · ampla</option>
                </select>
              </label>
              <p className="power-inline-notice">
                Protocolo não significa aprovação nem altera indicadores por si só.
                PL, PLP e PEC seguem seus ritos próprios; os efeitos só são avaliados
                após aprovação, promulgação e existência de valores-base cadastrados.
              </p>
              <button className="primary-button" type="submit">Protocolar na Câmara</button>
            </form>
          ) : user && !hasPresidentMandate && !mandateError ? (
            <p className="power-inline-notice">
              A iniciativa legislativa presidencial exige mandato ativo de Presidente da República.
            </p>
          ) : !user ? (
            <Link className="power-text-link" href="/login">Entre para participar do Governo →</Link>
          ) : null}
          {!openTurn && <p className="power-inline-notice">Não há turno aberto para protocolar proposta.</p>}
        </section>
      )}

      {branch === "executive" && (
        <section className="power-interaction-card">
          <div className="power-section-heading">
            <div>
              <p className="page-eyebrow">ATOS DO PODER EXECUTIVO</p>
              <h2>Minutas, assinatura e publicação</h2>
              <p>
                Atos só entram em vigor na simulação depois da assinatura por
                autoridade com mandato compatível e da publicação no Diário Oficial.
              </p>
            </div>
            <Link className="primary-button" href="/diario-oficial">
              Abrir Diário Oficial
            </Link>
          </div>

          {actsError ? (
            <p className="power-inline-notice">
              O motor de atos ainda não está disponível. Confira a migração 20261207210000.
            </p>
          ) : acts.length ? (
            <div className="power-record-list">
              {acts.map((act) => (
                <article key={act.id} className="power-record power-record-column">
                  <div className="power-record-content">
                    <span>
                      ATO Nº {act.act_number} · {labelForActType(act.act_type)} · {act.status === "published" ? "PUBLICADO" : "MINUTA"}
                    </span>
                    <h3>{act.title}</h3>
                    <p>{act.summary}</p>
                    <p className="power-record-meta">
                      Política: {labelForDomain(act.policy_domain)} · intensidade {act.impact_strength}/3 ·
                      {" "}{act.impact_direction === "improve" ? "melhoria pretendida" : "deterioração pretendida"}
                    </p>
                    <details className="power-record-details">
                      <summary>Texto integral</summary>
                      <p>{act.full_text}</p>
                    </details>
                  </div>
                  {act.status === "draft" && canSignAct(act.act_type) && openTurn && !mandateError && (
                    <form action={signExecutiveAct}>
                      <input type="hidden" name="act_id" value={act.id} />
                      <button className="primary-button" type="submit">Assinar e publicar</button>
                    </form>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <p className="power-inline-notice">Nenhum ato foi protocolado nesta temporada.</p>
          )}

          {user && (hasPresidentMandate || hasMinisterMandate) && openTurn && !mandateError ? (
            <form action={submitExecutiveAct} className="module-action-form power-bill-form">
              <h3 className="power-form-title">Protocolar ato</h3>
              <label className="form-field">
                <span>Espécie do ato</span>
                <select name="act_type" required defaultValue={hasPresidentMandate ? "decree" : "ministerial_order"}>
                  {hasPresidentMandate && <option value="decree">Decreto presidencial</option>}
                  {hasMinisterMandate && <option value="ministerial_order">Portaria ministerial</option>}
                  <option value="administrative_act">Ato administrativo</option>
                </select>
              </label>
              <label className="form-field">
                <span>Título</span>
                <input name="title" required minLength={3} maxLength={180} />
              </label>
              <label className="form-field">
                <span>Ementa</span>
                <textarea name="summary" required minLength={1} maxLength={2000} />
              </label>
              <label className="form-field">
                <span>Texto integral do ato</span>
                <textarea name="full_text" required minLength={1} maxLength={20000} rows={7} />
              </label>
              <div className="power-form-grid">
                <label className="form-field">
                  <span>Área de política pública</span>
                  <select name="policy_domain" required defaultValue="administration">
                    {policyDomains.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label className="form-field">
                  <span>Direção estimada da decisão</span>
                  <select name="direction" required defaultValue="improve">
                    <option value="improve">Melhoria pretendida</option>
                    <option value="worsen">Deterioração pretendida</option>
                  </select>
                </label>
                <label className="form-field">
                  <span>Intensidade da política</span>
                  <select name="strength" required defaultValue="1">
                    <option value="1">1 · limitada</option>
                    <option value="2">2 · moderada</option>
                    <option value="3">3 · ampla</option>
                  </select>
                </label>
              </div>
              <p className="power-inline-notice">
                Coeficientes são regras abstratas de jogo, versionadas e limitadas
                por turno; não representam previsões econômicas. Sem valor-base
                cadastrado, o efeito fica aguardando baseline e não inventa um indicador.
                PIB em BRL e saldo do Tesouro não são alterados automaticamente por esta regra.
              </p>
              <button className="primary-button" type="submit">Salvar minuta</button>
            </form>
          ) : user && !hasPresidentMandate && !hasMinisterMandate && !mandateError ? (
            <p className="power-inline-notice">
              A criação e assinatura de atos é reservada a mandatos executivos ativos.
              Sua conta pode acompanhar os atos publicados e consultar competências no Diário Oficial.
            </p>
          ) : !user ? (
            <Link className="power-text-link" href="/login">Entre para participar do governo →</Link>
          ) : null}
          {!openTurn && <p className="power-inline-notice">Não há turno aberto para publicar atos.</p>}
        </section>
      )}

      {branch === "legislative" && (
        <section className="power-interaction-card">
          <div className="power-section-heading">
            <div>
              <p className="page-eyebrow">PROCESSO LEGISLATIVO</p>
              <h2>Projetos, duas casas e deliberação</h2>
              <p>
                As presidências são eleitas pelos membros de cada Casa, por seis
                turnos. Elas organizam a pauta e encaminham matérias à comissão
                e ao plenário. Cada legislatura simulada dura doze turnos.
              </p>
            </div>
            <Link className="primary-button" href="/diario-oficial">Diário Oficial</Link>
          </div>

          <section className="house-leadership-grid" aria-label="Presidências das Casas">
            {houseLeadershipPanels.map((panel) => {
              const houseName = panel.house === "chamber"
                ? "Câmara dos Deputados"
                : "Senado Federal";
              const memberLabel = panel.house === "chamber" ? "deputado" : "senador";
              const canStartElection = Boolean(
                user && panel.memberMandate && openTurn &&
                  !panel.leader?.occupant_name &&
                  panel.election?.status !== "open"
              );
              const canCancelElection = Boolean(
                user && panel.memberMandate && panel.election?.status === "open" &&
                  (panel.election.opened_by === user.id || panel.chairMandate)
              );
              const winner = panel.election?.winner_profile_id
                ? candidateProfiles.find((profile) => profile.id === panel.election?.winner_profile_id)
                : null;

              return (
                <article className="house-leadership-card" key={panel.house}>
                  <p className="page-eyebrow">PRESIDÊNCIA DA CASA</p>
                  <h3>{houseName}</h3>
                  <p className="house-leadership-holder">
                    {panel.leader?.occupant_name ?? "Cargo sem presidente com mandato vigente"}
                  </p>
                  {panel.leader?.occupant_name && (
                    <p className="power-record-meta">
                      Mandato RPG: turnos {panel.leader.start_turn ?? "—"} a {panel.leader.end_turn ?? "—"}
                    </p>
                  )}
                  <p className="power-record-meta">
                    Eleição interna · maioria absoluta dos membros ativos · 6 turnos por mandato.
                    A reeleição consecutiva na mesma legislatura é vedada.
                  </p>

                  {panel.election?.status === "open" ? (
                    <div className="house-election-content">
                      <p className="power-inline-notice">
                        Eleição aberta · legislatura simulada {panel.election.legislature_number}.
                        Os votos são secretos e a apuração aparece após o encerramento.
                      </p>
                      {panel.candidates.length ? (
                        <div className="house-candidate-list">
                          {panel.candidates.map((candidate) => {
                            const profile = candidateProfiles.find(
                              (item) => item.id === candidate.profile_id
                            );
                            return (
                              <div className="house-candidate-row" key={candidate.profile_id}>
                                <span>{profile?.display_name ?? "Candidatura registrada"}</span>
                                {user && panel.memberMandate && !panel.userVoted && openTurn && (
                                  <form action={voteForHousePresident}>
                                    <input type="hidden" name="election_id" value={panel.election?.id} />
                                    <input
                                      type="hidden"
                                      name="candidate_profile_id"
                                      value={candidate.profile_id}
                                    />
                                    <button className="secondary-button" type="submit">Votar</button>
                                  </form>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="power-record-meta">Nenhuma candidatura registrada ainda.</p>
                      )}
                      {user && panel.memberMandate && !panel.userIsCandidate && openTurn && (
                        <form action={nominateForHousePresident}>
                          <input type="hidden" name="election_id" value={panel.election.id} />
                          <button className="secondary-button" type="submit">
                            Candidatar-se como {memberLabel}
                          </button>
                        </form>
                      )}
                      {panel.userVoted && (
                        <p className="power-record-meta">Seu voto secreto foi registrado.</p>
                      )}
                      {canCancelElection && (
                        <form action={cancelHousePresidentElection}>
                          <input type="hidden" name="election_id" value={panel.election.id} />
                          <button className="power-text-link" type="submit">Cancelar eleição</button>
                        </form>
                      )}
                    </div>
                  ) : panel.election?.status === "elected" ? (
                    <p className="power-inline-notice">
                      Resultado mais recente: {winner?.display_name ?? "candidato eleito"}.
                      {panel.results.length > 0 &&
                        ` Apuração: ${panel.results.map((result) => {
                          const profile = candidateProfiles.find(
                            (item) => item.id === result.candidate_profile_id
                          );
                          return `${profile?.display_name ?? "candidato"} ${result.votes_received}`;
                        }).join(" · ")} votos.`}
                    </p>
                  ) : panel.election?.status === "no_result" ? (
                    <p className="power-inline-notice">
                      A votação terminou sem maioria absoluta; uma nova eleição pode ser convocada.
                    </p>
                  ) : panel.election?.status === "cancelled" ? (
                    <p className="power-record-meta">A última eleição foi cancelada.</p>
                  ) : null}

                  {canStartElection && (
                    <form action={startHousePresidentElection}>
                      <input type="hidden" name="house_code" value={panel.house} />
                      <button className="primary-button" type="submit">Iniciar eleição interna</button>
                    </form>
                  )}
                  {user && !panel.memberMandate && (
                    <p className="power-record-meta">
                      Candidatura, voto e convocação são reservados a membros ativos desta Casa.
                    </p>
                  )}
                </article>
              );
            })}
          </section>

          {(leadershipError || presidencyViewError) && (
            <p className="power-inline-notice">
              A eleição das presidências ainda não está disponível. Confira a migração 20261207212000.
            </p>
          )}

          {billsError || votesError ? (
            <p className="power-inline-notice">
              O processo legislativo ainda não está disponível. Confira as migrações 20261207210000 e 20261207212000.
            </p>
          ) : bills.length ? (
            <div className="power-record-list">
              {bills.map((bill) => {
                const stage = bill.status === "vetoed"
                  ? "veto_override"
                  : bill.process_track === "constitutional_amendment"
                    ? `${bill.current_house}_round_${bill.legislative_round}`
                    : bill.current_house;
                const stageVotes = votes.filter((vote) => vote.bill_id === bill.id && vote.stage === stage);
                const yesVotes = stageVotes.filter((vote) => vote.vote === "yes").length;
                const noVotes = stageVotes.filter((vote) => vote.vote === "no").length;
                const alreadyVoted = Boolean(user && stageVotes.some((vote) => vote.profile_id === user.id));
                const canVoteHouse = bill.current_house === "chamber" ? hasDeputyMandate : hasSenatorMandate;
                const canVoteVeto = hasDeputyMandate || hasSenatorMandate;
                const canMove = canAdvanceCurrentBill(bill);

                return (
                  <article key={bill.id} className="power-record power-record-column">
                    <div className="power-record-content">
                      <span>
                        {bill.bill_number ?? "PROJETO"} · {bill.bill_type_label ?? "TIPO ANTERIOR"} · {labelForBillStatus(bill.status, bill.veto_override_result)}
                      </span>
                      <h3>{bill.title}</h3>
                      <p>{bill.summary}</p>
                      <p className="power-record-meta">
                        Casa responsável: {labelForHouse(bill.current_house)}
                        {bill.process_track === "constitutional_amendment" && bill.status === "plenary"
                          ? ` · ${bill.legislative_round}º turno de votação`
                          : ""}
                        {" "}· votos nesta etapa: {yesVotes} a favor / {noVotes} contra
                      </p>
                      <p className="power-record-meta">Rito: {labelForProcessTrack(bill.process_track)}</p>
                      {bill.policy_domain && (
                        <p className="power-record-meta">
                          Área de impacto declarada: {labelForDomain(bill.policy_domain)} · intensidade {bill.impact_strength}/3
                        </p>
                      )}
                      {bill.full_text && (
                        <details className="power-record-details">
                          <summary>Texto integral do projeto</summary>
                          <p>{bill.full_text}</p>
                        </details>
                      )}
                    </div>

                    {user && canMove && openTurn && !mandateError &&
                      ((bill.status === "draft" || bill.status === "introduced") ||
                        bill.status === "committee") && (
                        <form action={advanceBill} className="power-inline-actions">
                          <input type="hidden" name="bill_id" value={bill.id} />
                          <input
                            type="hidden"
                            name="next_stage"
                            value={bill.status === "committee" ? "plenary" : "committee"}
                          />
                          <button className="secondary-button" type="submit">
                            {bill.status === "committee"
                              ? "Incluir na pauta do plenário"
                              : "Encaminhar à comissão"}
                          </button>
                        </form>
                      )}

                    {user && !canMove && bill.current_house === "chamber" && hasDeputyMandate &&
                      (bill.status === "introduced" || bill.status === "committee") && (
                        <p className="power-record-meta">
                          O encaminhamento da pauta é competência do Presidente da Câmara.
                        </p>
                      )}
                    {user && !canMove && bill.current_house === "senate" && hasSenatorMandate &&
                      (bill.status === "introduced" || bill.status === "committee") && (
                        <p className="power-record-meta">
                          O encaminhamento da pauta é competência do Presidente do Senado.
                        </p>
                      )}

                    {user && bill.status === "plenary" && canVoteHouse && !alreadyVoted && openTurn && !mandateError && (
                      <form action={voteOnBill} className="power-inline-actions">
                        <input type="hidden" name="bill_id" value={bill.id} />
                        <label className="form-field power-vote-field">
                          <span>Seu voto · {labelForHouse(bill.current_house)}</span>
                          <select name="vote" defaultValue="yes">
                            <option value="yes">A favor</option>
                            <option value="no">Contra</option>
                            <option value="abstain">Abstenção</option>
                          </select>
                        </label>
                        <button className="primary-button" type="submit">Registrar voto</button>
                      </form>
                    )}

                    {user && bill.status === "vetoed" && bill.veto_override_result === "pending" &&
                      canVoteVeto && !alreadyVoted && openTurn && !mandateError && (
                      <form action={voteOnBill} className="power-inline-actions">
                        <input type="hidden" name="bill_id" value={bill.id} />
                        <label className="form-field power-vote-field">
                          <span>Votação conjunta sobre o veto</span>
                          <select name="vote" defaultValue="no">
                            <option value="yes">Derrubar o veto</option>
                            <option value="no">Manter o veto</option>
                            <option value="abstain">Abstenção</option>
                          </select>
                        </label>
                        <button className="primary-button" type="submit">Registrar voto</button>
                      </form>
                    )}

                    {user && hasPresidentMandate && bill.status === "approved" && openTurn && !mandateError && (
                      <form action={decideBill} className="power-decision-form">
                        <input type="hidden" name="bill_id" value={bill.id} />
                        <label className="form-field">
                          <span>Decisão presidencial</span>
                          <select name="decision" defaultValue="sanction">
                            <option value="sanction">Sancionar</option>
                            <option value="veto">Vetar</option>
                          </select>
                        </label>
                        <label className="form-field">
                          <span>Justificativa · obrigatória para veto</span>
                          <textarea name="reason" maxLength={2000} minLength={20} />
                        </label>
                        <button className="primary-button" type="submit">Registrar decisão</button>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="power-inline-notice">Nenhum projeto foi protocolado ainda.</p>
          )}

          {user && (hasDeputyMandate || hasSenatorMandate) && openTurn && !mandateError ? (
            <form action={submitBill} className="module-action-form power-bill-form">
              <h3 className="power-form-title">Protocolar proposição</h3>
              <label className="form-field">
                <span>Casa de origem</span>
                <select name="origin_house" required defaultValue={hasDeputyMandate ? "chamber" : "senate"}>
                  {hasDeputyMandate && <option value="chamber">Câmara dos Deputados</option>}
                  {hasSenatorMandate && <option value="senate">Senado Federal</option>}
                </select>
              </label>
              <label className="form-field">
                <span>Tipo da proposição</span>
                <select name="bill_type" required defaultValue="PL">
                  <option value="PL">Projeto de Lei (PL)</option>
                  <option value="PEC">Proposta de Emenda à Constituição (PEC)</option>
                  <option value="PLP">Projeto de Lei Complementar (PLP)</option>
                  <option value="PDL">Projeto de Decreto Legislativo (PDL)</option>
                  <option value="PRC">Projeto de Resolução da Câmara (PRC)</option>
                  <option value="PRS">Projeto de Resolução do Senado (PRS)</option>
                  <option value="PER">PER · rito configurável</option>
                  <option value="OUTRO">Outro tipo</option>
                </select>
              </label>
              <label className="form-field">
                <span>Sigla personalizada · somente para “Outro tipo”</span>
                <input
                  name="custom_type"
                  maxLength={10}
                  pattern="[A-Za-z][A-Za-z0-9]{1,9}"
                  title="Use de 2 a 10 letras ou números, sem espaços."
                  placeholder="Ex.: PDLT"
                />
              </label>
              <label className="form-field">
                <span>Rito para PER/Outro tipo</span>
                <select name="custom_track" defaultValue="presidential">
                  <option value="presidential">Duas Casas e decisão presidencial</option>
                  <option value="constitutional_amendment">PEC · dois turnos por Casa e 3/5</option>
                  <option value="congressional">Duas Casas e promulgação pelo Congresso</option>
                  <option value="chamber_resolution">Resolução da Câmara</option>
                  <option value="senate_resolution">Resolução do Senado</option>
                </select>
                <span className="form-help">
                  PL, PEC, PLP, PDL, PRC e PRS recebem rito automático; para PER/Outro,
                  escolha o rito correspondente.
                </span>
              </label>
              <label className="form-field">
                <span>Título</span>
                <input name="title" required minLength={3} maxLength={180} />
              </label>
              <label className="form-field">
                <span>Ementa</span>
                <textarea name="summary" required maxLength={2000} />
              </label>
              <label className="form-field">
                <span>Texto integral</span>
                <textarea name="full_text" required maxLength={20000} rows={7} />
              </label>
              <div className="power-form-grid">
                <label className="form-field">
                  <span>Área de política pública</span>
                  <select name="policy_domain" required defaultValue="administration">
                    {policyDomains.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label className="form-field">
                  <span>Direção estimada</span>
                  <select name="direction" required defaultValue="improve">
                    <option value="improve">Melhoria pretendida</option>
                    <option value="worsen">Deterioração pretendida</option>
                  </select>
                </label>
                <label className="form-field">
                  <span>Intensidade</span>
                  <select name="strength" required defaultValue="1">
                    <option value="1">1 · limitada</option>
                    <option value="2">2 · moderada</option>
                    <option value="3">3 · ampla</option>
                  </select>
                </label>
              </div>
              <p className="power-inline-notice">
                A numeração é automática por Casa, tipo e ano RPG. PEC exige dois
                turnos em cada Casa e três quintos dos membros ativos simulados em
                cada votação. Decretos legislativos e resoluções são promulgados
                pelo Legislativo, sem sanção presidencial. Os efeitos econômicos
                continuam condicionados a indicadores com valor-base cadastrado.
              </p>
              <button className="primary-button" type="submit">Protocolar proposição</button>
            </form>
          ) : user && !hasDeputyMandate && !hasSenatorMandate && !mandateError ? (
            <p className="power-inline-notice">
              Protocolar, avançar e votar projetos exige mandato legislativo ativo.
              As proposições e votações públicas podem ser acompanhadas nesta página.
            </p>
          ) : !user ? (
            <Link className="power-text-link" href="/login">Entre para participar do Legislativo →</Link>
          ) : null}
        </section>
      )}

      {branch === "judiciary" && (
        <div className="power-module-stack">
          <section className="power-interaction-card">
            <div className="power-section-heading">
              <div>
                <p className="page-eyebrow">PROCESSOS E DECISÕES</p>
                <h2>Justiça da simulação</h2>
                <p>
                  A distribuição usa somente as instituições já cadastradas:
                  Supremo Tribunal para                   matéria constitucional e Justiça Eleitoral para matéria
                  eleitoral. Outras competências não são simuladas sem tribunais
                  cadastrados. Processos e
                  decisões são públicos dentro do jogo.
                </p>
              </div>
              <Link className="primary-button" href="/diario-oficial">Diário Oficial</Link>
            </div>

            {casesError ? (
              <p className="power-inline-notice">
                O módulo judicial ainda não está disponível. Confira a migração 20261207210000.
              </p>
            ) : cases.length ? (
              <div className="power-record-list">
                {cases.map((judicialCase) => {
                  const canDecide = judicialCase.court_code === "electoral_court"
                    ? hasElectoralJudgeMandate
                    : hasSupremeJudgeMandate;
                  return (
                    <article key={judicialCase.id} className="power-record power-record-column">
                      <div className="power-record-content">
                        <span>
                          PROCESSO SIMULADO Nº {judicialCase.case_number} · {judicialCase.court_code === "electoral_court" ? "JUSTIÇA ELEITORAL" : "SUPREMO TRIBUNAL"}
                        </span>
                        <h3>{judicialCase.title}</h3>
                        <p><strong>Parte requerida:</strong> {judicialCase.respondent}</p>
                        <p>{judicialCase.facts}</p>
                        <p><strong>Pedido:</strong> {judicialCase.requested_relief}</p>
                        <p className="power-record-meta">{labelForOutcome(judicialCase.outcome)}</p>
                        {judicialCase.decision_reason && (
                          <details className="power-record-details" open>
                            <summary>Fundamentação</summary>
                            <p>{judicialCase.decision_reason}</p>
                          </details>
                        )}
                      </div>
                      {user && judicialCase.status === "filed" && canDecide && openTurn && !mandateError && (
                        <form action={decideCase} className="power-decision-form">
                          <input type="hidden" name="case_id" value={judicialCase.id} />
                          <label className="form-field">
                            <span>Dispositivo</span>
                            <select name="outcome" defaultValue="denied">
                              <option value="granted">Acolher o pedido</option>
                              <option value="denied">Negar o pedido</option>
                              <option value="partial">Acolher parcialmente</option>
                              <option value="dismissed">Encerrar sem análise do mérito</option>
                            </select>
                          </label>
                          <label className="form-field">
                            <span>Fundamentação da decisão</span>
                            <textarea name="reason" required minLength={20} maxLength={5000} rows={5} />
                          </label>
                          <button className="primary-button" type="submit">Decidir e publicar</button>
                        </form>
                      )}
                    </article>
                  );
                })}
              </div>
            ) : (
              <p className="power-inline-notice">Nenhum processo foi protocolado nesta temporada.</p>
            )}

            {user && openTurn ? (
              <form action={fileCase} className="module-action-form power-bill-form">
                <h3 className="power-form-title">Protocolar processo simulado</h3>
                <p className="power-inline-notice">
                  Não insira dados pessoais reais. Este é um ambiente de role-play,
                  sem validade jurídica, e as peças ficam públicas para os jogadores.
                </p>
                <label className="form-field">
                  <span>Competência</span>
                  <select name="case_type" required defaultValue="constitutional">
                    <option value="constitutional">Constitucional · Supremo Tribunal</option>
                    <option value="electoral">Eleitoral · Justiça Eleitoral</option>
                  </select>
                </label>
                <label className="form-field">
                  <span>Título do processo</span>
                  <input name="title" required minLength={5} maxLength={180} />
                </label>
                <label className="form-field">
                  <span>Parte requerida · use somente nomes fictícios</span>
                  <input name="respondent" required minLength={2} maxLength={160} />
                </label>
                <label className="form-field">
                  <span>Fatos e fundamentos</span>
                  <textarea name="facts" required minLength={20} maxLength={5000} rows={5} />
                </label>
                <label className="form-field">
                  <span>Pedido ao tribunal</span>
                  <textarea name="requested_relief" required minLength={5} maxLength={2000} />
                </label>
                <button className="primary-button" type="submit">Protocolar processo</button>
              </form>
            ) : !user ? (
              <Link className="power-text-link" href="/login">Entre para protocolar um processo simulado →</Link>
            ) : null}
          </section>

          <section className="power-interaction-card">
            <div className="power-section-heading">
              <div>
                <p className="page-eyebrow">MARCO LEGAL</p>
                <h2>Leis vigentes na simulação</h2>
              </div>
            </div>
            {lawsError ? (
              <p className="power-inline-notice">O acervo legal ainda não está disponível nesta base.</p>
            ) : laws.length ? (
              <div className="power-record-list">
                {laws.map((law) => (
                  <article key={law.id} className="power-record">
                    <div>
                      <span>{law.law_number}</span>
                      <h3>{law.title}</h3>
                      <p>{law.full_text}</p>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className="power-inline-notice">Nenhuma lei promulgada foi cadastrada.</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
