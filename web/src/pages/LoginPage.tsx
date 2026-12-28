import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useAuth } from "../AuthGate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GalileoMark } from "@/components/galileo-mark";

interface AuthUser {
	id: string;
	username: string;
	role: string;
	createdAt: string;
}

export function LoginPage() {
	const navigate = useNavigate();
	const { refresh } = useAuth();
	const [searchParams] = useSearchParams();
	const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
	const [username, setUsername] = useState(() => {
		try { return localStorage.getItem("galileo.username") ?? ""; } catch { return ""; }
	});
	const [password, setPassword] = useState("");
	const [confirm, setConfirm] = useState("");
	const [remember, setRemember] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		fetch("/api/auth/status")
			.then((response) => response.ok ? response.json() as Promise<{ needsSetup: boolean }> : { needsSetup: false })
			.then((data) => setNeedsSetup(data.needsSetup))
			.catch(() => setNeedsSetup(false));
	}, []);

	async function submit(event: FormEvent) {
		event.preventDefault();
		if (needsSetup && password !== confirm) {
			setError("Passwords do not match");
			return;
		}
		setBusy(true);
		setError(null);
		try {
			const response = await fetch("/api/auth/login", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ username, password, remember }),
			});
			const data = (await response.json().catch(() => ({}))) as { error?: string; user?: AuthUser };
			if (!response.ok) {
				setError(data.error ?? "Sign-in failed");
				setBusy(false);
				return;
			}
			try { localStorage.setItem("galileo.username", data.user?.username ?? username); } catch { /* private mode */ }
			await refresh();
			navigate(searchParams.get("next") && searchParams.get("next")!.startsWith("/") ? searchParams.get("next")! : "/", { replace: true });
		} catch {
			setError("Could not reach the server");
			setBusy(false);
		}
	}

	return (
		<main className="grid min-h-dvh w-full place-items-center bg-background px-4 py-10 text-foreground">
			<form onSubmit={submit} className="mx-auto w-full max-w-sm rounded-md border border-border bg-card p-6 shadow-xl" data-testid="login-form">
				<div className="mb-6 flex flex-col items-center gap-3 text-center">
					<GalileoMark className="size-10" />
					<h1 className="font-title text-2xl tracking-tight">{needsSetup ? "Create your account" : "Sign in"}</h1>
					<p className="text-sm text-muted-foreground">
						{needsSetup ? "First run — this account becomes the admin." : "Galileo"}
					</p>
				</div>
				<label className="mb-4 block">
					<span className="mb-1.5 block font-ui text-sm">Username</span>
					<Input
						value={username}
						onChange={(event) => setUsername(event.target.value)}
						autoComplete="username"
						autoFocus
						required
						data-testid="login-username"
					/>
				</label>
				<label className="mb-4 block">
					<span className="mb-1.5 block font-ui text-sm">Password</span>
					<Input
						type="password"
						value={password}
						onChange={(event) => setPassword(event.target.value)}
						autoComplete={needsSetup ? "new-password" : "current-password"}
						required
						data-testid="login-password"
					/>
				</label>
				{needsSetup && (
					<label className="mb-4 block">
						<span className="mb-1.5 block font-ui text-sm">Confirm password</span>
						<Input
							type="password"
							value={confirm}
							onChange={(event) => setConfirm(event.target.value)}
							autoComplete="new-password"
							required
							data-testid="login-confirm"
						/>
					</label>
				)}
				<label className="mb-5 flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
					<input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} data-testid="login-remember" />
					Remember me on this device
				</label>
				{error && <p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}
				<Button type="submit" className="w-full" disabled={busy || needsSetup === null} data-testid="login-submit">
					{needsSetup ? "Create account" : "Sign in"}
				</Button>
			</form>
		</main>
	);
}