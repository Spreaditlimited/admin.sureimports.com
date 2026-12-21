# Control focus appearance

The owner's 21 December 2026 preference removes prominent border highlights and outer focus rings from the main website and admin. Both root layouts import byte-identical local copies of `app/control-focus.css`; the canonical copy is in the main website repository. The shared foundation, its palette and the other applications remain unchanged.

Normal field boundaries stay visible. Focused native fields retain the neutral control-border colour, and composite searches/currency fields have no extra outer outline or ring. Fields use a subtle inset surface; keyboard-focused buttons and links use underlining and a small brightness change. Existing validation borders marked with `aria-invalid`, `data-invalid` or the listed destructive/red utilities retain their semantic colour. High-contrast mode retains the system keyboard outline.

`data-si-focus-container` identifies composite currency/search wrappers so the treatment applies to the entire field, with transparent inner inputs. It is present on the main catalogue search, main dashboard search and admin currency field; the admin search also has the existing `data-si-search-field` hook. Other existing wrappers using Tailwind focus-within ring utilities are covered without changing their geometry.

Use the same stylesheet in both repositories when maintaining this preference. The scoped `!important` declarations intentionally override older focus utilities and the foundation's existing search-focus declarations. They apply to focus appearance only, not normal borders, selected workflow states or stored values.

Visual verification covered the admin currency fields, search and keyboard-focused Save action, plus the main shop search, its keyboard-focused Search action and footer email field, in representative light/dark states. No fee settings, subscriptions, carts or orders were submitted. The temporary main-site preview was stopped afterward. Deployments still require express release approval and Git integration.
