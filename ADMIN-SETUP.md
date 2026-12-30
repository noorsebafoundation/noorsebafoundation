# Noorseba Foundation Admin Panel

## বর্তমান ব্যবস্থা
- Admin page: `admin/index.html`
- API: Cloudflare Worker `noorseba-admin-api`
- API URL: `https://noorseba-admin-api.noorsebafoundation.workers.dev`
- GitHub repository: `noorsebafoundation/noorsebafoundation`
- নিরাপদ কাজের branch: `admin-panel-preview`
- একটিমাত্র admin username: `noorsebaadmin`
- ওয়েবসাইটের নাম **Noorseba Foundation** স্থির রাখা হয়েছে; প্যানেল থেকে নাম বদলানো যাবে না।

## অ্যাডমিন প্যানেল কী করতে পারে
লগইন করার পর branch-এর website files দেখা, text/code ফাইল সম্পাদনা ও সংরক্ষণ, ছবি/ফাইল আপলোড এবং ফাইল মুছে ফেলার ব্যবস্থা আছে। HTML-এ থাকা page text, section, menu, links, images, contact details এবং SEO metadata ফাইল সম্পাদনার মাধ্যমে পরিবর্তন করা যায়। এটি এখনো আলাদা visual CMS নয়; তাই HTML/JSON ফাইল সম্পাদনার প্রয়োজন হতে পারে।

নিরাপত্তার জন্য admin interface, Worker source, GitHub Actions configuration এবং এই setup guide API দিয়ে পরিবর্তন/মুছে ফেলা/ওভাররাইট করা যাবে না।

## গুরুত্বপূর্ণ নিরাপত্তা
- Worker-এর বর্তমান source code-এ write target সরাসরি `admin-panel-preview` branch-এ pin করা। `main`-এ কোনো write যাবে না।
- GitHub token, password hash ও session secret শুধু Cloudflare Worker secrets-এ থাকবে; repository বা browser code-এ নয়।
- Session cookie HttpOnly, Secure, SameSite=None এবং ৮ ঘণ্টা মেয়াদি।
- `RATE_LIMIT` KV binding যুক্ত থাকলে login rate limiting সক্রিয় হবে। KV না থাকলে login rate limiting সক্রিয় হবে না; production ব্যবহারের আগে KV binding যোগ করতে হবে।
- `workers.dev` এবং website domain আলাদা হওয়ায় কিছু browser third-party cookie block করতে পারে। Android browser-এ login session পরীক্ষা জরুরি।
- Cloudflare Worker health endpoint আগে পরীক্ষা করা হয়েছে: `/api/health`।

## Cloudflare Worker deploy / update
GitHub branch-এ Worker source update হলেই Cloudflare Dashboard-এর deployed Worker নিজে থেকে update হয় না। Cloudflare Dashboard-এ:
1. Workers & Pages → `noorseba-admin-api` খুলুন।
2. Edit code-এ যান।
3. GitHub-এর `worker/src/index.js`-এর সর্বশেষ সম্পূর্ণ code বসান।
4. Deploy চাপুন।
5. এই URL খুলে health পরীক্ষা করুন: `https://noorseba-admin-api.noorsebafoundation.workers.dev/api/health`

Worker-এর Variables and Secrets-এ এগুলো থাকতে হবে:
- `ADMIN_USERNAME` = `noorsebaadmin`
- `ADMIN_PASSWORD_HASH` = PBKDF2-SHA256 hash; format `base64(salt):base64(hash)`, 310,000 iterations, 32-byte hash
- `SESSION_SECRET` = কমপক্ষে ৩২ bytes-এর random secret
- `GITHUB_TOKEN` = repository-scoped fine-grained token, Contents read/write
- `ALLOWED_ORIGINS` = `https://www.noorsebafoundation.org,https://noorsebafoundation.org,https://noorsebafoundation.github.io`

Secrets কখনো ChatGPT-তে পাঠাবেন না।

## Login rate limiting (production-এর আগে)
Cloudflare Dashboard-এ Workers & Pages → KV থেকে `NOORSEBA_ADMIN_RATE_LIMIT` নামে একটি KV namespace তৈরি করুন। এরপর Worker-এর Settings → Bindings → Add binding → KV namespace:
- Variable name: `RATE_LIMIT`
- KV namespace: `NOORSEBA_ADMIN_RATE_LIMIT`

তারপর Worker আবার Deploy করুন।

## প্রকাশ ও পরীক্ষা
বর্তমানে preview branch-এ কাজ হচ্ছে। GitHub Pages preview URL বা `/admin/`-এ প্রবেশাধিকার পাওয়া যাচ্ছে কি না, এবং cookie-সহ login/file operations ঠিকমতো কাজ করছে কি না—এগুলো browser দিয়ে পরীক্ষা না করা পর্যন্ত live site-এ প্রকাশিত বলে ধরা যাবে না। Preview যাচাইয়ের পরই production branch-এ পরিবর্তন নেওয়া উচিত।

## Browser test checklist
1. Admin page খোলে কি না
2. ভুল password দিলে login প্রত্যাখ্যান করে কি না
3. সঠিক username/password দিয়ে login হয় কি না
4. file list আসে কি না
5. একটি test text file save হয় কি না
6. একটি test image upload হয় কি না
7. test file delete হয় কি না
8. logout-এর পর protected API আর কাজ করে না কি না
9. ৮ ঘণ্টা পর session expire হয় কি না
