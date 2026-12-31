"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/admin/models/model-ui";
import { createSchoolRole, getSchoolMarketAudience, setSchoolRoleMember, type SchoolMarketAudience } from "@/lib/school-market-admin";

export function SchoolRoleMembers({ onChanged }: { onChanged: () => void }) {
  const [audience, setAudience] = useState<SchoolMarketAudience>();
  const [name, setName] = useState("");
  const [roleId, setRoleId] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const role = audience?.roles.find(item => item.id === roleId);

  async function update(action?: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action?.();
      setAudience(await getSchoolMarketAudience());
      if (action) onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "角色设置未保存");
    } finally { setBusy(false); }
  }

  function create(event: FormEvent) {
    event.preventDefault();
    if (busy || !name.trim()) return;
    void update(async () => {
      setRoleId((await createSchoolRole(name.trim())).id);
      setName("");
    });
  }

  return <Panel>
    <details className="p-[18px] text-[13px]" onToggle={event => {
      if (event.currentTarget.open && !audience && !busy) void update();
    }}>
      <summary className="cursor-pointer text-[15px] font-bold text-[#172A24] dark:text-stone-100">角色与成员</summary>
      {error && <p role="alert" className="my-2 text-[#92382F] dark:text-rose-300">{error}</p>}
      {!audience && error && <Button variant="outline" className="mt-2" onClick={() => void update()} disabled={busy}>重新加载</Button>}
      {audience && <>
        <form className="my-3 flex flex-wrap items-end gap-2" onSubmit={create}>
          <label className="grid gap-1">角色名称<input className="rounded-md border bg-background px-2 py-1" value={name}
            maxLength={60} required onChange={event => setName(event.target.value)} /></label>
          <Button type="submit" variant="outline" disabled={busy}>添加角色</Button>
        </form>
        <label className="grid max-w-sm gap-1">管理成员所属角色
          <select aria-label="管理成员所属角色" className="rounded-md border bg-background px-2 py-1" value={roleId} onChange={event => setRoleId(Number(event.target.value))}>
            <option value={0}>选择角色</option>
            {audience.roles.filter(item => !item.builtin).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        {role && <ul className="mt-3 grid gap-2 sm:grid-cols-2 md:grid-cols-3">{audience.members.map(member => <li key={member.id}>
          <label className="flex items-center gap-2"><input type="checkbox" checked={role.members.includes(member.id)} disabled={busy}
            onChange={event => { const enabled = event.target.checked; void update(() => setSchoolRoleMember(role.id, member.id, enabled)); }} />{member.name}</label>
        </li>)}</ul>}
      </>}
    </details>
  </Panel>;
}
