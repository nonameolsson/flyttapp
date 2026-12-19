<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let name = $derived(data.profile.display_name ?? data.profile.email);
</script>

<svelte:head>
	<title>{m.app_name()}</title>
</svelte:head>

<h1>{m.home_greeting({ name })}</h1>
<p>{m.home_household({ name: data.household.name })}</p>

<section class="card">
	<h2>{m.home_next_title()}</h2>
	<p>{m.home_next_body()}</p>
	<ul>
		<li><a href={resolve('/(app)/settings')}>{m.home_setup_settings()}</a></li>
		<li><a href={resolve('/(app)/household')}>{m.home_invite_partner()}</a></li>
	</ul>
</section>
