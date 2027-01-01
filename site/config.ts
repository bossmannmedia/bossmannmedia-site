export const SITE = "https://bossmannmedia.org";
export const WHATSAPP = "https://whatsapp.com/channel/0029VbDzIW6HQbRucFB4hi0J";
// The BossmannMedia Page. This number is public, unlike the access token.
export const FACEBOOK_PAGE_ID = "1037549999433866";
export const TAGLINE = "News. Truth. Perspective.";
export const PAGE_SIZE = 24;

export interface Category {
  slug: string;
  nav: string;
  name: string;
  tag: string;
  intro: string;
  url: string;
}

const category = (slug: string, nav: string, name: string, tag: string, intro: string): Category => ({ slug, nav, name, tag, intro, url: `/category/${slug}/` });

export const CATEGORIES: Category[] = [
  category("nigeria", "Nigeria", "Nigeria", "Nigeria", "Policy, leadership and the national conversation."),
  category("politics", "Politics", "Politics & Governance", "Politics & Governance", "Elections, institutions and the use of public power."),
  category("security", "Security", "Security & Society", "Security", "Public safety, policing and the communities affected."),
  category("business", "Business", "Economy & Business", "Business", "The economy explained, from policy to household budgets."),
  category("opinion", "Opinion", "Opinion & Analysis", "Opinion", "Argument and perspective, clearly labelled."),
];

export const findCategory = (slug: string) => CATEGORIES.find((c) => c.slug === slug);
