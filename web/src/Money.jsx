/** Le symbole du PokéDollar : un P barré deux fois. Il prend la couleur et la taille du texte. */
export const PokeDollar = () => (
  <svg className="pokedollar" viewBox="166 86 228 369" aria-hidden="true">
    <path fill="currentColor" fillRule="evenodd" d="M210 86H320C362 86 394 126 394 171C394 218 362 254 320 254H262V277H333V324H262V360H333V408H262V455H210V408H166V360H210V324H166V277H210ZM262 131V209H320C339 209 354 190 354 171C354 150 340 131 320 131Z" />
  </svg>
);

/** Un montant dans un bouton ou le journal : le symbole devant le nombre, comme dans les jeux. */
export default function Money({ value }) {
  return <span className="money" title={`${value} PokéDollars`}><PokeDollar />{value}<span className="sr-only"> PokéDollars</span></span>;
}
