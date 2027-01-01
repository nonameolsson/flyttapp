<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_PRIVACY_CONTACT } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
</script>

<svelte:head>
	<title>{m.privacy_title()} · {m.app_name()}</title>
</svelte:head>

<!-- The privacy notice (GDPR art. 13): who, what, why, where, how long, rights. -->
<main class="narrow privacy">
	<h1>{m.app_name()}</h1>
	<h2>{m.privacy_title()}</h2>
	<p>{m.privacy_intro()}</p>

	<h3>{m.privacy_controller_title()}</h3>
	<p>{PUBLIC_PRIVACY_CONTACT ?? m.privacy_controller_unset()}</p>

	<h3>{m.privacy_data_title()}</h3>
	<ul>
		<li>{m.privacy_data_account()}</li>
		<li>{m.privacy_data_household()}</li>
		<li>{m.privacy_data_finances()}</li>
		<li>{m.privacy_data_devices()}</li>
		<li>{m.privacy_data_listings()}</li>
		<li>{m.privacy_data_viewing()}</li>
		<li>{m.privacy_data_inspection()}</li>
		<li>{m.privacy_data_near()}</li>
		<li>{m.privacy_data_camera()}</li>
		<li>{m.privacy_data_move()}</li>
		<li>{m.privacy_data_boxes()}</li>
		<li>{m.privacy_data_lists()}</li>
		<li>{m.privacy_data_helpers()}</li>
	</ul>
	<p>{m.privacy_data_never()}</p>

	<h3>{m.privacy_purpose_title()}</h3>
	<p>{m.privacy_purpose()}</p>

	<h3>{m.privacy_sharing_title()}</h3>
	<ul>
		<li>{m.privacy_sharing_household()}</li>
		<li>{m.privacy_sharing_links()}</li>
		<li>{m.privacy_sharing_processors()}</li>
		<li>{m.privacy_sharing_push()}</li>
		<li>{m.privacy_sharing_travel()}</li>
		<li>{m.privacy_sharing_ai()}</li>
	</ul>

	<h3>{m.privacy_cookies_title()}</h3>
	<p>{m.privacy_cookies()}</p>

	<h3>{m.privacy_retention_title()}</h3>
	<p>{m.privacy_retention()}</p>

	<h3>{m.privacy_rights_title()}</h3>
	<p>{m.privacy_rights()}</p>

	<p>
		<a href={resolve('/signup')}>{m.signup_title()}</a> ·
		<a href={resolve('/login')}>{m.login_title()}</a>
	</p>
</main>

<style>
	main.privacy {
		max-width: 38rem;
	}

	h3 {
		margin: 1.5rem 0 0.4rem;
		font-size: 1rem;
	}

	ul {
		padding-left: 1.2rem;
	}

	li + li {
		margin-top: 0.35rem;
	}
</style>
