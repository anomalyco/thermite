# The site's build: the page with its title filled in, and its style beside it.
set -e
mkdir -p dist
sed "s/{{title}}/$SITE_TITLE/" src/index.html > dist/index.html
cp src/style.css dist/style.css
