import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface ListedUser {
	id: string;
	username: string;
	role: string;
	createdAt: string;
}

export function UsersSection() {
	const [users, setUsers] = useState<ListedUser[]>([]);
	const [username, setUsername] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	async function load() {
		const response = await fetch("/api/auth/users");
		if (response.ok) setUsers(((await response.json()) as { users: ListedUser[] }).users);
	}

	useEffect(() => { void load(); }, []);

	async function create(event: FormEvent) {
		event.preventDefault();
		setBusy(true);
		setError(null);
		const response = await fetch("/api/auth/users", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ username, password }),
		});
		const data = (await response.json().catch(() => ({}))) as { error?: string };
		setBusy(false);
		if (!response.ok) {
			setError(data.error ?? "Could not create user");
			return;
		}
		setUsername("");
		setPassword("");
		await load();
	}

	async function remove(user: ListedUser) {
		const response = await fetch(`/api/auth/users?id=${encodeURIComponent(user.id)}`, { method: "DELETE" });
		if (response.ok) await load();
		else setError("Could not delete user");
	}

	return (
		<div className="flex flex-col gap-6 p-6">
			<div>
				<h3 className="font-title text-xl tracking-tight">Users</h3>
				<p className="mt-1 text-sm text-muted-foreground">Accounts for this home service. Each user has their own chats, graph and settings.</p>
			</div>
			<ul className="flex flex-col divide-y divide-border rounded-md border border-border">
				{users.map((user) => (
					<li key={user.id} className="flex items-center gap-3 px-4 py-2.5">
						<span className="font-ui text-sm">{user.username}</span>
						<span className="text-xs text-muted-foreground">{user.role}</span>
						{user.role !== "admin" && (
							<Button variant="ghost" size="sm" className="ml-auto" onClick={() => void remove(user)}>Delete</Button>
						)}
					</li>
				))}
				{users.length === 0 && <li className="px-4 py-3 text-sm text-muted-foreground">No users yet.</li>}
			</ul>
			<form onSubmit={create} className="flex flex-col gap-3 rounded-md border border-border p-4">
				<h4 className="font-ui text-sm">Add user</h4>
				<Input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Username" autoComplete="off" required />
				<Input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Password (min 8 characters)" autoComplete="new-password" required />
				{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
				<Button type="submit" disabled={busy} className="self-start">Add user</Button>
			</form>
		</div>
	);
}