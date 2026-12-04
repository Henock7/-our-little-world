# Our Little World

Un monde privé, rien qu'à vous deux : messages, maison à décorer, compagnon, jeux à deux, dessin partagé, souvenirs, lettres, projets, soirées.

**Ouvrir l'appli :** https://henock7.github.io/-our-little-world/

## Comment ça marche
1. Crée ton compte (e-mail + mot de passe).
2. « Créer notre monde » → l'appli te donne un code de 6 caractères.
3. Envoie le lien + le code à ton amour : il ou elle crée son compte et entre le code.
4. Sur iPhone : Safari → Partager → « Sur l'écran d'accueil » pour l'avoir comme une appli.

## Technique
- `index.html` : toute l'appli (une seule page).
- Données, comptes, temps réel et fichiers : Supabase. Chaque couple n'a accès qu'à ses propres données (règles de sécurité dans `supabase.sql`).
- La clé présente dans `index.html` est la clé **publique** de Supabase (prévue pour être visible). Aucune clé secrète ne doit jamais être ajoutée ici.
