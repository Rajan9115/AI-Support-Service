# @resolveai/widget

Embeddable Shadow DOM customer-support chat widget for ResolveAI.

## Script Tag Embedding

Only pass your public project identifier (`proj_pub_...`). Never expose secret API keys (`rsk_...`) in frontend code.

```html
<script
  src="https://cdn.yourdomain.com/widget.global.js"
  data-resolveai-public-id="proj_pub_your_project_id"
  data-resolveai-api-url="https://api.yourdomain.com"
  data-resolveai-title="Support"
  data-resolveai-color="#0f172a"
  defer
></script>
```

## Programmatic Mounting

```ts
import { mountResolveAIWidget } from "@resolveai/widget";

const widget = mountResolveAIWidget({
  publicId: "proj_pub_your_project_id",
  apiBaseUrl: "https://api.yourdomain.com",
  endUserId: "cust_123",
  theme: {
    title: "Acme Support",
    subtitle: "Typically replies in seconds",
    primaryColor: "#0f172a",
    position: "bottom-right",
  },
});
```
