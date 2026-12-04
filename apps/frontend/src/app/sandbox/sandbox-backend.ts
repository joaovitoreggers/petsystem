import { checklistProblem, computeValidUntil, documentProblems, isExpired, teamCompositionProblem } from '../pet/emission-rules';
import { buildChecklistGroups, GasKey, GasReading, Pet } from '../pet/pet-mock-data';
import { WorkPermitSignature } from '../pet/services/work-permit-signatures-api.service';
import { newId } from './sandbox-seed';
import { SandboxData, SandboxUser } from './sandbox-types';

export class SandboxHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface SandboxResult {
  status: number;
  body: unknown;
}

type Body = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const ok = (body: unknown, status = 200): SandboxResult => ({ status, body });
const noContent = (): SandboxResult => ({ status: 204, body: null });
const fail = (status: number, message: string): never => {
  throw new SandboxHttpError(status, message);
};

const ROLE_RANK: Record<string, number> = {
  'platform-admin': 100,
  admin: 50,
  gestor: 40,
  tecnico: 10,
  porteiro: 10,
  operador: 10,
};
const rank = (role: string) => ROLE_RANK[role] ?? 0;

// Mesmos limites de gás do back-end (work-permits/gas-limits.ts).
const GAS_LIMITS: Record<GasKey, { label: string; unit: string; min?: number; max: number; decimals: number }> = {
  o2: { label: 'O₂', unit: '%', min: 19.5, max: 23, decimals: 1 },
  co: { label: 'CO', unit: 'ppm', max: 25, decimals: 0 },
  h2s: { label: 'H₂S', unit: 'ppm', max: 8, decimals: 1 },
  lel: { label: 'LEL', unit: '%', max: 10, decimals: 0 },
};

function gasViolations(gas: GasReading, timestamp: string) {
  const alerts: NonNullable<Pet['atmosphereAlerts']> = [];
  (Object.keys(GAS_LIMITS) as GasKey[]).forEach((key) => {
    const limit = GAS_LIMITS[key];
    const value = gas[key];
    const v = value.toFixed(limit.decimals);
    let message: string | null = null;
    if (limit.min !== undefined && value < limit.min) {
      message = `${limit.label} em ${v} ${limit.unit}, abaixo do mínimo de ${limit.min} ${limit.unit}.`;
    } else if (value > limit.max) {
      message = `${limit.label} em ${v} ${limit.unit}, acima do limite de ${limit.max} ${limit.unit}.`;
    }
    if (message) {
      const limitText =
        limit.min !== undefined ? `${limit.min}–${limit.max} ${limit.unit}` : `máx. ${limit.max} ${limit.unit}`;
      alerts.push({ gas: key, value, limitText, message, timestamp });
    }
  });
  return alerts;
}

const AREA_INFO: { id: string; label: string; nr: string }[] = [
  { id: 'confinado', label: 'Espaço confinado', nr: 'NR-33' },
  { id: 'altura', label: 'Trabalho em altura', nr: 'NR-35' },
  { id: 'eletrico', label: 'Serviço elétrico', nr: 'NR-10' },
  { id: 'maquinas', label: 'Máquinas e bloqueio', nr: 'NR-12' },
  { id: 'descarga', label: 'Descarga de gases/líquidos', nr: 'NR-20' },
  { id: 'naval', label: 'Indústria naval', nr: 'NR-34' },
  { id: 'plataforma', label: 'Plataforma de petróleo', nr: 'NR-37' },
];

const hhmm = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Token falso, só para o app tratar como sessão válida — nada é assinado. */
export function makeSandboxToken(userId: string): string {
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64({ alg: 'none' })}.${b64({ sub: userId, exp: Math.floor(Date.now() / 1000) + 8 * 3600 })}.sandbox`;
}

function userIdFromToken(token: string | null): string | null {
  if (!token) return null;
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.sub === 'string' ? payload.sub : null;
  } catch {
    return null;
  }
}

/**
 * Back-end de mentira que roda no navegador do visitante: mesmas rotas,
 * formatos e regras de negócio principais da API real, sobre um conjunto de
 * dados em memória (persistido só no localStorage deste navegador). É o que
 * faz o sandbox cobrir o sistema inteiro sem tocar o banco de ninguém.
 */
export class SandboxBackend {
  // Códigos de PIN pendentes: curtos, não são persistidos.
  private readonly pinCodes = new Map<string, string>();

  constructor(
    private readonly data: SandboxData,
    private readonly persist: () => void,
    private readonly token: () => string | null,
    private readonly origin: string,
  ) {}

  handle(method: string, path: string, body: Body = {}): SandboxResult {
    const segments = path.replace(/^\/+|\/+$/g, '').split('/');
    const [resource, ...rest] = segments;
    const result = this.route(method.toUpperCase(), resource, rest, body);
    if (method.toUpperCase() !== 'GET') this.persist();
    return result;
  }

  // ── infraestrutura ────────────────────────────────────────────────────
  private me(): SandboxUser {
    const id = userIdFromToken(this.token());
    const user = this.data.users.find((u) => u.id === id);
    return user ?? fail(401, 'Sessão inválida');
  }

  private requireRole(...roles: string[]): SandboxUser {
    const me = this.me();
    if (me.role !== 'platform-admin' && !roles.includes(me.role)) {
      fail(403, 'Seu papel não permite esta ação');
    }
    return me;
  }

  // Mesma regra do back-end para a gestão de usuários.
  private assertCanManage(me: SandboxUser, targetRole: string, isSelf = false): void {
    if (rank(targetRole) > rank(me.role)) fail(403, 'Você não pode gerenciar um usuário com papel superior ao seu');
    const mayManagePeers = me.role === 'admin' || me.role === 'platform-admin';
    if (rank(targetRole) === rank(me.role) && !mayManagePeers && !isSelf) {
      fail(403, 'Só um papel acima do seu pode gerenciar um usuário com o mesmo papel');
    }
  }

  private route(method: string, resource: string, rest: string[], body: Body): SandboxResult {
    switch (resource) {
      case 'auth':
        return this.auth(method, rest, body);
      case 'users':
        return this.users(method, rest, body);
      case 'company-groups':
        return this.tenancy(method, rest, body);
      case 'team-members':
        return this.teamMembers(method, rest, body);
      case 'companies':
        return this.companies(method, rest, body);
      case 'work-teams':
        return this.workTeams(method, rest, body);
      case 'company-locations':
        return this.simpleCrud(method, rest, body, 'locations', 'Local');
      case 'emergency-contacts':
        return this.simpleCrud(method, rest, body, 'contacts', 'Contato');
      case 'checklist-items':
        return this.simpleCrud(method, rest, body, 'checklistItems', 'Item');
      case 'work-permits':
        return this.workPermits(method, rest, body);
      case 'work-permit-signatures':
        return this.signatures(method, rest, body);
      case 'evacuation':
        return this.evacuation(method, rest, body);
      case 'pet-analysis':
        return this.petAnalysis();
      default:
        return fail(404, 'Rota não encontrada');
    }
  }

  // ── auth ──────────────────────────────────────────────────────────────
  private loginResult(user: SandboxUser) {
    const group = this.data.groups.find((g) => g.id === user.companyGroupId);
    const branch = this.data.branches.find((b) => b.id === user.branchId);
    return {
      accessToken: makeSandboxToken(user.id),
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
        companyGroupId: user.companyGroupId,
        branchId: user.branchId,
        companyGroupName: group?.name ?? null,
        branchName: branch?.name ?? null,
      },
    };
  }

  loginAs(userId: string) {
    const user = this.data.users.find((u) => u.id === userId);
    return user ? this.loginResult(user) : fail(404, 'Usuário não encontrado');
  }

  private auth(method: string, rest: string[], body: Body): SandboxResult {
    if (method === 'POST' && rest[0] === 'login') {
      const user = this.data.users.find(
        (u) => u.email.toLowerCase() === String(body['email'] ?? '').trim().toLowerCase(),
      );
      if (!user || user.password !== body['password']) return fail(401, 'Credenciais inválidas');
      return ok(this.loginResult(user));
    }
    if (method === 'DELETE' && rest[0] === 'webauthn') return noContent();
    return fail(400, 'A biometria do aparelho não está disponível no sandbox — use e-mail e senha.');
  }

  // ── usuários ──────────────────────────────────────────────────────────
  private publicUser(u: SandboxUser) {
    const { password: _password, ...rest } = u;
    return rest;
  }

  private users(method: string, rest: string[], body: Body): SandboxResult {
    const me = this.me();
    const visible = (u: SandboxUser) =>
      me.role === 'platform-admin' || (u.companyGroupId === me.companyGroupId && (!me.branchId || u.branchId === me.branchId));
    const id = rest[0];

    if (method === 'GET' && !id) {
      return ok(this.data.users.filter(visible).map((u) => this.publicUser(u)));
    }
    if (method === 'GET') {
      const user = this.data.users.find((u) => u.id === id && visible(u));
      return user ? ok(this.publicUser(user)) : fail(404, 'Usuário não encontrado');
    }

    this.requireRole('admin', 'gestor');
    if (method === 'POST') {
      const role = String(body['role'] ?? '');
      this.assertCanManage(me, role);
      if (this.data.users.some((u) => u.email.toLowerCase() === String(body['email']).toLowerCase())) {
        fail(409, 'Este email já está em uso');
      }
      const companyGroupId = role === 'platform-admin' ? null : (body['companyGroupId'] ?? me.companyGroupId ?? null);
      if (role !== 'platform-admin' && !companyGroupId) fail(400, 'Informe o grupo de empresas para este usuário');
      const branchId = role === 'platform-admin' ? null : (me.branchId ?? body['branchId'] ?? null);
      const created: SandboxUser = {
        id: newId(),
        name: body['name'],
        email: body['email'],
        password: body['password'],
        role,
        phone: body['phone'] ?? null,
        companyGroupId,
        branchId,
      };
      this.data.users.push(created);
      return ok(this.publicUser(created), 201);
    }

    const current = this.data.users.find((u) => u.id === id && visible(u));
    if (!current) return fail(404, 'Usuário não encontrado');
    this.assertCanManage(me, current.role, current.id === me.id);

    if (method === 'PATCH') {
      if (body['role'] !== undefined) this.assertCanManage(me, String(body['role']), current.id === me.id);
      if (
        body['email'] !== undefined &&
        this.data.users.some((u) => u.id !== id && u.email.toLowerCase() === String(body['email']).toLowerCase())
      ) {
        fail(409, 'Este email já está em uso');
      }
      for (const key of ['name', 'email', 'role', 'phone', 'branchId'] as const) {
        if (body[key] !== undefined) (current as unknown as Body)[key] = body[key];
      }
      if (body['password']) current.password = body['password'];
      if (current.role === 'platform-admin') {
        current.companyGroupId = null;
        current.branchId = null;
      }
      return ok(this.publicUser(current));
    }
    if (method === 'DELETE') {
      if (id === me.id) fail(409, 'Você não pode excluir seu próprio usuário');
      this.data.users = this.data.users.filter((u) => u.id !== id);
      return noContent();
    }
    return fail(404, 'Rota não encontrada');
  }

  // ── grupos e filiais ──────────────────────────────────────────────────
  private tenancy(method: string, rest: string[], body: Body): SandboxResult {
    const me = this.me();
    const [groupId, sub, branchId] = rest;
    const name = typeof body['name'] === 'string' ? body['name'].trim() : '';
    const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
    const canSee = (gid: string) => me.role === 'platform-admin' || me.companyGroupId === gid;

    if (!groupId) {
      if (me.role !== 'platform-admin') fail(403, 'Apenas o administrador da plataforma gerencia grupos');
      if (method === 'GET') return ok(this.data.groups);
      if (method === 'POST') {
        if (!name) fail(400, 'Informe o nome do grupo');
        if (this.data.groups.some((g) => sameName(g.name, name))) fail(409, 'Já existe um grupo de empresas com esse nome');
        const group = { id: newId(), name, createdAt: new Date().toISOString() };
        this.data.groups.push(group);
        return ok(group, 201);
      }
    }

    const group = this.data.groups.find((g) => g.id === groupId);
    if (!group || !canSee(group.id)) return fail(404, 'Grupo de empresas não encontrado');

    if (!sub) {
      if (me.role !== 'platform-admin') fail(403, 'Apenas o administrador da plataforma gerencia grupos');
      if (method === 'PATCH') {
        if (this.data.groups.some((g) => g.id !== group.id && sameName(g.name, name))) {
          fail(409, 'Já existe um grupo de empresas com esse nome');
        }
        if (name) group.name = name;
        return ok(group);
      }
      if (method === 'DELETE') {
        const inUse =
          this.data.branches.some((b) => b.companyGroupId === group.id) ||
          this.data.users.some((u) => u.companyGroupId === group.id);
        if (inUse) fail(409, 'Não é possível excluir: ainda há filiais, usuários, PETs ou funcionários vinculados a este grupo');
        this.data.groups = this.data.groups.filter((g) => g.id !== group.id);
        return noContent();
      }
    }

    if (sub === 'branches') {
      const branches = this.data.branches.filter((b) => b.companyGroupId === group.id);
      if (method === 'GET' && !branchId) return ok(branches);
      this.requireRole('admin');
      if (method === 'POST') {
        if (!name) fail(400, 'Informe o nome da filial');
        if (branches.some((b) => sameName(b.name, name))) fail(409, 'Já existe uma filial com esse nome neste grupo de empresas');
        const branch = { id: newId(), companyGroupId: group.id, name, createdAt: new Date().toISOString() };
        this.data.branches.push(branch);
        return ok(branch, 201);
      }
      const branch = branches.find((b) => b.id === branchId);
      if (!branch) return fail(404, 'Filial não encontrada');
      if (method === 'PATCH') {
        if (branches.some((b) => b.id !== branch.id && sameName(b.name, name))) {
          fail(409, 'Já existe uma filial com esse nome neste grupo de empresas');
        }
        if (name) branch.name = name;
        return ok(branch);
      }
      if (method === 'DELETE') {
        const inUse =
          this.data.users.some((u) => u.branchId === branch.id) ||
          this.data.teamMembers.some((m) => m.unit === branch.name) ||
          this.data.pets.some((p) => p.unit === branch.name);
        if (inUse) fail(409, 'Não é possível excluir: ainda há usuários, PETs ou funcionários vinculados a esta filial');
        this.data.branches = this.data.branches.filter((b) => b.id !== branch.id);
        return noContent();
      }
    }
    return fail(404, 'Rota não encontrada');
  }

  // ── funcionários ──────────────────────────────────────────────────────
  private teamMembers(method: string, rest: string[], body: Body): SandboxResult {
    this.me();
    const [registration, sub] = rest;
    const strip = (m: SandboxData['teamMembers'][number]) => {
      const { pin: _pin, ...pub } = m;
      return pub;
    };
    if (method === 'GET') {
      if (['admin', 'gestor', 'tecnico', 'platform-admin'].includes(this.me().role)) {
        return ok(this.data.teamMembers.map(strip));
      }
      const today = new Date().toLocaleDateString('en-CA');
      return ok(
        this.data.teamMembers.map((m) => ({
          ...strip(m),
          fit: Object.values(m.documents ?? {}).every((date) => !date || String(date) >= today),
          phone: null,
          documents: {},
        })),
      );
    }
    if (method === 'POST' && !registration) {
      this.requireRole('admin', 'gestor');
      if (this.data.teamMembers.some((m) => m.registration === body['registration'])) {
        fail(409, 'Já existe um funcionário cadastrado com essa matrícula');
      }
      const member = { ...(body as SandboxData['teamMembers'][number]), pin: null };
      Object.assign(member, this.affiliation(body, null));
      this.data.teamMembers.push(member);
      return ok(strip(member), 201);
    }
    const me = sub === 'pin' ? this.requireRole('admin', 'gestor', 'tecnico') : this.requireRole('admin', 'gestor');
    const member = this.data.teamMembers.find((m) => m.registration === registration);
    if (!member) return fail(404, 'Funcionário não encontrado');
    if (method === 'POST' && sub === 'pin' && rest[2] === 'code') {
      if (!member.phone) fail(400, 'Este funcionário não tem telefone cadastrado');
      const code = String(Math.floor(100000 + Math.random() * 900000));
      this.pinCodes.set(member.registration, code);
      return ok({ delivery: 'not_configured', devCode: code });
    }
    if (method === 'PATCH' && sub === 'pin') {
      if (!/^\d{4,6}$/.test(String(body['pin']))) fail(400, 'O PIN deve ter de 4 a 6 dígitos numéricos');
      if (body['code']) {
        if (this.pinCodes.get(member.registration) !== String(body['code'])) fail(400, 'Código incorreto');
        this.pinCodes.delete(member.registration);
      } else {
        if (me.role === 'tecnico') fail(403, 'Informe o código enviado ao telefone do funcionário');
        if (String(body['reason'] ?? '').trim().length < 10) fail(400, 'Descreva o motivo (mínimo de 10 caracteres)');
      }
      member.pin = String(body['pin']);
      return noContent();
    }
    if (method === 'PATCH') {
      for (const key of ['name', 'role', 'company', 'unit', 'isThirdParty', 'documents', 'phone'] as const) {
        if (body[key] !== undefined) (member as unknown as Body)[key] = body[key];
      }
      if (body['companyId'] !== undefined || body['teamId'] !== undefined) {
        Object.assign(member, this.affiliation(body, member));
      }
      return ok(strip(member));
    }
    if (method === 'DELETE') {
      this.data.teamMembers = this.data.teamMembers.filter((m) => m.registration !== registration);
      return noContent();
    }
    return fail(404, 'Rota não encontrada');
  }

  // Empresa/equipe do funcionário: a equipe tem de ser da empresa; o nome e o
  // "terceiro" vêm do cadastro da empresa (mesma regra do back-end).
  private affiliation(body: Body, current: SandboxData['teamMembers'][number] | null): Body {
    const companyId = body['companyId'] !== undefined ? body['companyId'] : (current?.companyId ?? null);
    if (!companyId) {
      if (body['teamId']) fail(400, 'Escolha a empresa antes da equipe');
      return {};
    }
    const company = this.data.companies.find((c) => c.id === companyId);
    if (!company) return fail(400, 'Empresa não encontrada');
    const teamId =
      body['teamId'] !== undefined
        ? body['teamId']
        : current && current.companyId !== company.id
          ? null
          : (current?.teamId ?? null);
    if (teamId && !this.data.workTeams.some((t) => t.id === teamId && t.companyId === company.id)) {
      fail(400, 'Equipe não encontrada nessa empresa');
    }
    return { companyId: company.id, teamId, company: company.name, isThirdParty: company.isThirdParty };
  }

  // ── empresas e equipes ────────────────────────────────────────────────
  private companies(method: string, rest: string[], body: Body): SandboxResult {
    this.me();
    const id = rest[0];
    if (method === 'GET') return ok(this.data.companies);
    this.requireRole('admin', 'gestor');
    const nameTaken = (name: string, except?: string) =>
      this.data.companies.some((c) => c.id !== except && c.name.toLowerCase() === name.toLowerCase());
    if (method === 'POST') {
      const name = String(body['name'] ?? '').trim().replace(/\s+/g, ' ');
      if (!name) fail(400, 'Informe o nome da empresa');
      if (nameTaken(name)) fail(409, 'Já existe uma empresa com esse nome');
      const created = { id: newId(), name, isThirdParty: body['isThirdParty'] === true };
      this.data.companies.push(created);
      return ok(created, 201);
    }
    const company = this.data.companies.find((c) => c.id === id);
    if (!company) return fail(404, 'Empresa não encontrada');
    if (method === 'PATCH') {
      if (body['name'] !== undefined) {
        const name = String(body['name']).trim().replace(/\s+/g, ' ');
        if (!name) fail(400, 'Informe o nome da empresa');
        if (nameTaken(name, company.id)) fail(409, 'Já existe uma empresa com esse nome');
        company.name = name;
      }
      if (body['isThirdParty'] !== undefined) company.isThirdParty = body['isThirdParty'] === true;
      for (const m of this.data.teamMembers.filter((x) => x.companyId === company.id)) {
        m.company = company.name;
        m.isThirdParty = company.isThirdParty;
      }
      return ok(company);
    }
    if (method === 'DELETE') {
      const teams = this.data.workTeams.filter((t) => t.companyId === company.id).length;
      if (teams > 0) fail(409, `A empresa ainda tem ${teams} equipe(s): exclua as equipes antes de excluir a empresa`);
      const members = this.data.teamMembers.filter((m) => m.companyId === company.id).length;
      if (members > 0) {
        fail(409, `A empresa ainda tem ${members} funcionário(s) vinculado(s): mude o vínculo deles antes de excluir`);
      }
      this.data.companies = this.data.companies.filter((c) => c.id !== company.id);
      return noContent();
    }
    return fail(404, 'Rota não encontrada');
  }

  private workTeams(method: string, rest: string[], body: Body): SandboxResult {
    this.me();
    const id = rest[0];
    if (method === 'GET') return ok(this.data.workTeams);
    this.requireRole('admin', 'gestor');
    const duplicate = (companyId: string, name: string, except?: string) =>
      this.data.workTeams.some(
        (t) => t.id !== except && t.companyId === companyId && t.name.toLowerCase() === name.toLowerCase(),
      );
    const message = 'Essa empresa já tem uma equipe com esse nome';
    if (method === 'POST') {
      if (!this.data.companies.some((c) => c.id === body['companyId'])) fail(400, 'Empresa não encontrada');
      const name = String(body['name'] ?? '').trim().replace(/\s+/g, ' ');
      if (!name) fail(400, 'Informe o nome da equipe');
      if (duplicate(body['companyId'], name)) fail(409, message);
      const created = { id: newId(), companyId: String(body['companyId']), name };
      this.data.workTeams.push(created);
      return ok(created, 201);
    }
    const team = this.data.workTeams.find((t) => t.id === id);
    if (!team) return fail(404, 'Equipe não encontrada');
    if (method === 'PATCH') {
      const name = String(body['name'] ?? team.name).trim().replace(/\s+/g, ' ');
      if (!name) fail(400, 'Informe o nome da equipe');
      if (duplicate(team.companyId, name, team.id)) fail(409, message);
      team.name = name;
      return ok(team);
    }
    if (method === 'DELETE') {
      const members = this.data.teamMembers.filter((m) => m.teamId === team.id).length;
      if (members > 0) {
        fail(409, `A equipe ainda tem ${members} funcionário(s) vinculado(s): mude o vínculo deles antes de excluir`);
      }
      this.data.workTeams = this.data.workTeams.filter((t) => t.id !== team.id);
      return noContent();
    }
    return fail(404, 'Rota não encontrada');
  }

  // ── locais, brigada, checklist ────────────────────────────────────────
  private simpleCrud(
    method: string,
    rest: string[],
    body: Body,
    key: 'locations' | 'contacts' | 'checklistItems',
    label: string,
  ): SandboxResult {
    this.me();
    if (method !== 'GET') this.requireRole('admin', 'gestor');
    const list = this.data[key] as { id: string }[];
    const id = rest[0];
    if (method === 'GET') return ok(list);
    if (method === 'POST') {
      const created = { ...body, id: newId() };
      list.push(created);
      return ok(created, 201);
    }
    const index = list.findIndex((item) => item.id === id);
    if (index < 0) return fail(404, `${label} não encontrado`);
    if (method === 'PATCH') {
      list[index] = { ...list[index], ...body, id };
      return ok(list[index]);
    }
    if (method === 'DELETE') {
      list.splice(index, 1);
      return noContent();
    }
    return fail(404, 'Rota não encontrada');
  }

  // ── PETs ──────────────────────────────────────────────────────────────
  private nextPetId(): string {
    const prefix = `PET-${new Date().getFullYear()}-`;
    const max = this.data.pets
      .filter((p) => p.id.startsWith(prefix))
      .reduce((m, p) => Math.max(m, Number(p.id.slice(prefix.length)) || 0), 0);
    return `${prefix}${String(max + 1).padStart(4, '0')}`;
  }

  private requireSignatures(
    match: (s: WorkPermitSignature) => boolean,
    roles: WorkPermitSignature['petRole'][],
    message: string,
  ): WorkPermitSignature[] {
    const found = this.data.signatures.filter(match);
    for (const role of roles) {
      if (!found.some((s) => s.petRole === role)) fail(400, message);
    }
    return found;
  }

  // Mesmas travas de emissão da API.
  private assertEmissionRules(body: Body): void {
    const areas: Pet['areas'] = body['areas'] ?? [];
    const team: NonNullable<Pet['team']> = body['team'] ?? [];
    if (areas.includes('confinado') && !body['gas']) fail(400, 'Informe a medição atmosférica antes de emitir esta PET');
    const composition = teamCompositionProblem(areas, team);
    if (composition) fail(400, composition);
    for (const person of team) {
      const member = this.data.teamMembers.find((m) => m.registration === person.registration);
      const problems = documentProblems(member?.documents, areas);
      if (problems.length > 0) fail(400, `Entrada bloqueada. ${person.name}: ${problems.join(', ')}`);
    }
    const checklist = checklistProblem(buildChecklistGroups(areas, this.data.checklistItems), body['checklist']);
    if (checklist) fail(400, checklist);
  }

  private workPermits(method: string, rest: string[], body: Body): SandboxResult {
    if (method !== 'GET') this.requireRole('admin', 'gestor', 'tecnico');
    this.me();
    const [id, sub] = rest;
    if (method === 'GET' && !id) {
      const sorted = [...this.data.pets].sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start));
      return ok(sorted);
    }
    if (method === 'POST') {
      let technician = String(body['technician'] ?? '');
      const draftId = body['draftId'] as string | undefined;
      const petId = this.nextPetId();
      const validUntil = computeValidUntil(body['plannedEnd']);
      if (draftId) {
        this.assertEmissionRules(body);
        if (!validUntil) fail(400, 'O término previsto precisa ser um horário nas próximas 12 horas');
        const sigs = this.requireSignatures(
          (s) => s.draftId === draftId && s.lifecycleEvent === 'abertura',
          ['emitente', 'executante'],
          'É necessário coletar a assinatura do emitente e do executante antes de emitir a PET',
        );
        technician = sigs.find((s) => s.petRole === 'emitente')!.signerName;
        sigs.forEach((s) => {
          s.workPermitId = petId;
        });
      }
      const pet: Pet = {
        id: petId,
        areas: body['areas'],
        location: body['location'],
        unit: body['unit'],
        teamSize: body['teamSize'],
        date: body['date'],
        start: body['start'],
        end: '',
        timeLabel: body['start'],
        technician,
        status: 'aberta',
        coordinates: body['coordinates'] ?? '',
        gas: body['gas'],
        alarm: body['alarm'] ?? false,
        criticalAlerts: body['criticalAlerts'],
        team: body['team'],
        companyPhone: body['companyPhone'],
        description: body['description'],
        serviceType: body['serviceType'],
        executingCompany: body['executingCompany'],
        plannedStart: body['plannedStart'],
        plannedEnd: body['plannedEnd'],
        checklist: body['checklist'],
        fireWatchRounds: body['fireWatchRounds'],
        validUntil: validUntil?.toISOString(),
      };
      this.data.pets.push(pet);
      return ok(pet, 201);
    }

    const pet = this.data.pets.find((p) => p.id === id);
    if (!pet) return fail(404, 'PET não encontrada');
    if (sub === 'photo') {
      const photos = (this.data.photos ??= {});
      if (method === 'GET') {
        return photos[pet.id] ? ok({ dataUrl: photos[pet.id] }) : fail(404, 'Esta PET não tem foto');
      }
      if (method === 'PUT') {
        if (pet.status === 'fechada') fail(409, 'A PET já foi encerrada: não é possível alterar a foto');
        const dataUrl = String(body['dataUrl'] ?? '');
        const mime = /^data:(image\/(?:jpeg|png|webp));base64,/.exec(dataUrl)?.[1];
        if (!mime) fail(400, 'Formato de imagem não suportado — use JPEG, PNG ou WebP');
        photos[pet.id] = dataUrl;
        pet.photoMime = mime;
        return ok(pet);
      }
    }
    if (method === 'GET' && sub === 'signatures') {
      return ok(this.data.signatures.filter((s) => s.workPermitId === pet.id));
    }
    if (method === 'PATCH' && sub === 'close') {
      const signatureIds: string[] = body['signatureIds'] ?? [];
      if (signatureIds.length === 0) fail(400, 'É necessário assinar o encerramento para fechar esta PET');
      const sigs = signatureIds.map(
        (sid) =>
          this.data.signatures.find(
            (s) => s.id === sid && s.workPermitId === pet.id && s.lifecycleEvent === 'encerramento',
          ) ?? fail(400, 'Assinatura de encerramento não encontrada para esta PET'),
      );
      pet.status = 'fechada';
      pet.end = body['end'];
      pet.durationMinutes = body['durationMinutes'];
      pet.closeReason = body['reason'];
      pet.closedBy = sigs.map((s) => s.signerName).join(', ');
      return ok(pet);
    }
    if (method === 'PATCH' && sub === 'reading') {
      if (isExpired(pet)) fail(409, 'A PET venceu: encerre-a e emita uma nova');
      const gas = body['gas'] as GasReading;
      const time = hhmm();
      const text = `O₂ ${gas.o2.toFixed(1)}% · CO ${gas.co.toFixed(0)} ppm · H₂S ${gas.h2s.toFixed(1)} ppm · LEL ${gas.lel.toFixed(0)}%`;
      const violations = gasViolations(gas, time);
      pet.gas = gas;
      pet.readings = [...(pet.readings ?? []), { time, text }];
      pet.atmosphereAlerts = [...violations, ...(pet.atmosphereAlerts ?? [])];
      pet.alarm = violations.length > 0;
      return ok(pet);
    }
    return fail(404, 'Rota não encontrada');
  }

  // ── assinaturas eletrônicas ───────────────────────────────────────────
  private addSignature(
    base: Body,
    signerName: string,
    method: WorkPermitSignature['method'],
    geolocation: WorkPermitSignature['geolocation'],
  ): WorkPermitSignature {
    const signature: WorkPermitSignature = {
      id: newId(),
      workPermitId: base['workPermitId'] ?? null,
      draftId: base['draftId'] ?? null,
      petRole: base['petRole'],
      lifecycleEvent: base['lifecycleEvent'],
      signerName,
      method,
      geolocation: geolocation ?? null,
      signedAt: new Date().toISOString(),
    };
    this.data.signatures.push(signature);
    return signature;
  }

  private pendingBiometric = new Map<string, Body>();

  private signatures(method: string, rest: string[], body: Body): SandboxResult {
    this.requireRole('admin', 'gestor', 'tecnico');
    const me = this.me();
    const [kind, action] = rest;

    if (method === 'GET' && kind === 'draft') {
      return ok(this.data.signatures.filter((s) => s.draftId === action));
    }
    if (kind === 'biometria' && action === 'options') {
      const challengeId = newId();
      this.pendingBiometric.set(challengeId, body);
      return ok({ options: { challenge: 'sandbox', timeout: 1000 }, challengeId });
    }
    if (kind === 'biometria' && action === 'verify') {
      const base = this.pendingBiometric.get(body['challengeId']);
      if (!base) fail(401, 'Assinatura por biometria expirou — tente novamente');
      this.pendingBiometric.delete(body['challengeId']);
      return ok(this.addSignature(base!, me.name, 'biometria', body['geolocation']), 201);
    }
    if (kind === 'cracha-pin' && action === 'verify') {
      const member = this.data.teamMembers.find((m) => m.registration === body['registration']);
      if (!member) fail(400, 'Funcionário não encontrado para este crachá');
      if (!member!.pin) {
        fail(400, 'Este funcionário ainda não tem PIN cadastrado — peça a um técnico ou gestor para cadastrar em Funcionários');
      }
      if (member!.pin !== String(body['pin'])) fail(401, 'PIN incorreto');
      return ok(this.addSignature(body, member!.name, 'cracha_pin', body['geolocation']), 201);
    }
    if (kind === 'otp' && action === 'send') {
      let signerName = me.name;
      if (body['registration']) {
        const member = this.data.teamMembers.find((m) => m.registration === body['registration']);
        if (!member) fail(400, 'Funcionário não encontrado para esta matrícula');
        signerName = member!.name;
      }
      const otpId = newId();
      const code = String(Math.floor(100000 + Math.random() * 900000));
      this.data.pendingOtps.push({
        otpId,
        code,
        petRole: body['petRole'],
        lifecycleEvent: body['lifecycleEvent'],
        draftId: body['draftId'] ?? null,
        workPermitId: body['workPermitId'] ?? null,
        signerName,
      });
      // Sem provedor de SMS no sandbox: o código volta na resposta, como o
      // back-end real faz em desenvolvimento.
      return ok({ otpId, delivery: 'not_configured', devCode: code }, 201);
    }
    if (kind === 'otp' && action === 'verify') {
      const pending = this.data.pendingOtps.find((o) => o.otpId === body['otpId']);
      if (!pending) fail(401, 'Código expirado — peça um novo código');
      if (pending!.code !== String(body['code'])) fail(401, 'Código incorreto');
      this.data.pendingOtps = this.data.pendingOtps.filter((o) => o.otpId !== pending!.otpId);
      return ok(this.addSignature(pending as unknown as Body, pending!.signerName, 'sms_otp', body['geolocation']), 201);
    }
    return fail(404, 'Rota não encontrada');
  }

  // ── evacuação ─────────────────────────────────────────────────────────
  private evacuation(method: string, rest: string[], body: Body): SandboxResult {
    if (method === 'GET' && rest[0] === 'public') return this.publicStatus(rest[1]);
    this.me();
    if (method === 'GET' && rest[0] === 'active') {
      this.requireRole('admin', 'gestor', 'tecnico');
      return ok(
        this.data.alerts
          .filter((a) => !a.resolvedAt)
          .map((a) => ({ alertId: a.id, triggeredAt: a.triggeredAt, workPermitId: a.workPermitId })),
      );
    }
    if (method === 'POST' && rest[1] === 'resolve') this.requireRole('admin', 'gestor', 'tecnico');
    if (method === 'POST' && rest[0] === 'trigger') {
      const alert = {
        id: newId(),
        workPermitId: null as string | null,
        triggeredAt: new Date().toISOString(),
        resolvedAt: null as string | null,
      };
      const workPermitId = (body['workPermitId'] as string | undefined) ?? null;
      if (workPermitId) {
        if (!this.data.pets.some((p) => p.id === workPermitId)) fail(404, 'PET não encontrada');
        alert.workPermitId = workPermitId;
      }
      this.data.alerts.push(alert);
      return ok(
        {
          alertId: alert.id,
          statusUrl: `${this.origin}/status/${alert.id}?sandbox=1`,
          contactsNotified: this.data.contacts.length,
          // Nada é enviado de verdade: o sandbox só simula o disparo.
          deliveries: this.data.contacts.map((c) => ({ contactId: c.id, sms: 'sent', whatsapp: 'sent' })),
        },
        201,
      );
    }
    if (method === 'POST' && rest[1] === 'resolve') {
      const alert = this.data.alerts.find((a) => a.id === rest[0]);
      if (!alert) return fail(404, 'Alerta de evacuação não encontrado');
      alert.resolvedAt = alert.resolvedAt ?? new Date().toISOString();
      return noContent();
    }
    return fail(404, 'Rota não encontrada');
  }

  private publicStatus(alertId: string): SandboxResult {
    const alert = this.data.alerts.find((a) => a.id === alertId);
    if (!alert) return fail(404, 'Alerta de evacuação não encontrado');
    const base = { alertId: alert.id, triggeredAt: alert.triggeredAt, resolvedAt: alert.resolvedAt };
    if (alert.workPermitId) {
      const p = this.data.pets.find((x) => x.id === alert.workPermitId);
      return ok({
        ...base,
        workPermit: p
          ? { id: p.id, location: p.location, unit: p.unit, areas: p.areas, status: p.status, teamSize: p.teamSize, technician: p.technician }
          : null,
        summary: null,
      });
    }
    const open = this.data.pets.filter((p) => p.status !== 'fechada');
    return ok({
      ...base,
      workPermit: null,
      summary: {
        openPets: open.length,
        peopleInField: open.reduce((s, p) => s + p.teamSize, 0),
        units: new Set(open.map((p) => p.unit)).size,
      },
    });
  }

  // ── análise de causas (no lugar da IA) ────────────────────────────────
  private petAnalysis(): SandboxResult {
    this.requireRole('admin', 'gestor');
    const permits = this.data.pets;
    const byArea = AREA_INFO.map((info) => {
      const list = permits.filter((p) => p.areas.includes(info.id as never));
      const occurrences = list.filter((p) => p.status === 'ocorrencia').length;
      return {
        areaId: info.id,
        areaLabel: info.label,
        nr: info.nr,
        total: list.length,
        occurrences,
        occurrenceRate: list.length ? Number((occurrences / list.length).toFixed(2)) : 0,
      };
    });
    const map = new Map<string, number>();
    permits.forEach((p) => map.set(p.date, (map.get(p.date) ?? 0) + 1));
    const byDate = [...map.entries()].map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date));
    const avgPerDay = byDate.length ? permits.length / byDate.length : 0;
    const unusualDays = byDate.filter((d) => avgPerDay > 0 && d.count > avgPerDay * 1.5);
    const unusualAreas = byArea.filter((a) => a.total > 0 && a.occurrenceRate > 0.25);
    const summary = {
      totalCount: permits.length,
      openCount: permits.filter((p) => p.status !== 'fechada').length,
      closedCount: permits.filter((p) => p.status === 'fechada').length,
      totalOccurrences: permits.filter((p) => p.status === 'ocorrencia').length,
      avgPerDay: Number(avgPerDay.toFixed(2)),
      byArea,
      byDate,
      unusualDays,
      unusualAreas,
    };

    const active = byArea.filter((a) => a.total > 0).sort((a, b) => b.total - a.total);
    const causes = active
      .map(
        (a) =>
          `${a.areaLabel} (${a.nr}): ${a.total} PET(s)${a.occurrences ? `, ${a.occurrences} com ocorrência` : ''} — ${
            a.occurrences
              ? 'revisar a atmosfera e os controles de entrada antes de liberar novas permissões.'
              : 'volume coerente com manutenções programadas da área.'
          }`,
      )
      .join('\n');
    const anomalies =
      unusualDays.length || unusualAreas.length
        ? [
            ...unusualDays.map((d) => `Dia ${d.date}: ${d.count} PETs, acima da média de ${summary.avgPerDay} por dia.`),
            ...unusualAreas.map((a) => `${a.areaLabel}: taxa de ocorrência de ${Math.round(a.occurrenceRate * 100)}%, fora do padrão.`),
          ].join('\n')
        : 'Nenhuma anomalia foi detectada no período.';
    const reportText = [
      'RESUMO:',
      `Foram analisadas ${summary.totalCount} PETs (${summary.openCount} em aberto e ${summary.closedCount} encerradas), com média de ${summary.avgPerDay} por dia e ${summary.totalOccurrences} ocorrência(s).`,
      '',
      'PRINCIPAIS CAUSAS POR ÁREA:',
      causes || 'Sem atividade relevante no período.',
      '',
      'ANOMALIAS DETECTADAS:',
      anomalies,
      '',
      'RECOMENDAÇÕES:',
      '1. Reforçar a medição atmosférica antes e durante a entrada em espaços confinados.',
      '2. Revisar a validade de ASO e NR dos funcionários antes de cada emissão.',
      '3. Acompanhar as áreas com ocorrência em reuniões semanais do SESMT.',
      '4. Garantir vigia e resgatista designados em toda PET de espaço confinado.',
      '',
      '(Relatório de demonstração gerado localmente no sandbox, sem uso de IA externa.)',
    ].join('\n');
    return ok({ generatedAt: new Date().toISOString(), summary, reportText });
  }
}
