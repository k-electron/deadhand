import { plain } from '../../codex';
import { describeOffer } from '../../run/run';
import { MIN_DECK, unsellable } from '../../run/shop';
import type { Screen as ScreenState } from '../../game/contracts';
import { useColumns } from '../columns';
import { useUi } from '../context';
import { Say } from '../describe';
import { Cut } from '../glyphs';
import { Tip } from '../hints/screen';
import { Intro } from '../intro';
import { Icon } from '../icons';
import { OfferFace } from '../offer';
import { Button, followMouse, HpPips, Screen, Stat, ViceBar } from '../widgets';

export function Shop({ screen }: { screen: Extract<ScreenState, { id: 'shop' }> }) {
  const { game, open } = useUi();
  void game.rev.value;
  const run = game.run.value;
  const stock = useColumns<HTMLUListElement>();
  if (!run) return null;
  const { shop } = screen;
  const thin = run.deck.length <= MIN_DECK;

  return (
    <Screen
      name="shop"
      title="Shop"
      sub="Everything has a price. Yours was low."
      aside={<><HpPips hp={run.hp} max={run.maxHp} term="health" /><Stat icon="coin" value={run.gold} label="gold" term="gold" /></>}
    >
      {/* Above the stock: under it, a line is below the fold. */}
      <Tip at="shop" />
      <ul class="stock" ref={stock}>
        {shop.items.map((item, i) => {
          const told = describeOffer(run, item.offer);
          // With one heart missing, two cannot be healed, and the card must not say they can.
          const info = item.offer.kind === 'heal' && run.hp < run.maxHp
            ? { ...told, text: `Heal ${Math.min(item.offer.amount, run.maxHp - run.hp)} [health].` } : told;
          const why = item.sold ? null : unsellable(run, item.offer);
          const read = plain(info.text);
          const short = !item.sold && !why && run.gold < item.price;
          return (
            <li key={i}>
              <button
                type="button"
                class={`sheet offer kind-${item.offer.kind}${info.rarity ? ` r-${info.rarity}` : ''}${item.sold ? ' sold' : ''}${short || why ? ' short' : ''}`}
                data-autofocus={i === 0 || undefined}
                aria-disabled={item.sold || short || !!why || undefined}
                aria-label={item.sold ? `${info.title}, sold`
                  : why ? `${info.title}, ${item.price} gold, not for sale. ${why} ${read}`
                    : `Buy ${info.title} for ${item.price} gold${short ? ', not enough gold' : ''}. ${read}`}
                onClick={() => { if (!item.sold) game.buy(i); }}
                onPointerMove={followMouse}
              >
                <OfferFace offer={item.offer} info={info} />
                {(why || short) && <span class="why">{why ?? `You need ${item.price - run.gold} more gold.`}</span>}
                <span class="price">{item.sold ? 'Sold' : <><Icon name="coin" />{item.price}</>}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {shop.items.some((it) => it.offer.kind === 'vice') && <Intro id="vices" />}
      {shop.items.some((it) => it.offer.kind === 'trick') && <Intro id="trick" />}
      <p class="message" role="status">{screen.message}</p>
      <div class="services">
        <Button off={shop.removalUsed || thin || run.gold < shop.removalPrice} onClick={() => game.buyRemoval()}>
          {shop.removalUsed ? 'Card removal used' : thin ? 'Deck too thin to cut' : <>Remove a card: <span class="nowrap">{shop.removalPrice} gold</span></>}
          {!shop.removalUsed && !thin && run.gold < shop.removalPrice && <small>You need {shop.removalPrice - run.gold} more gold.</small>}
        </Button>
        <Button off={run.gold < shop.rerollPrice} onClick={() => game.reroll()}>
          <span data-term="reroll">Reroll stock:</span> <span class="nowrap">{shop.rerollPrice} gold</span>
          {run.gold < shop.rerollPrice && <small>You need {shop.rerollPrice - run.gold} more gold.</small>}
        </Button>
        <Button onClick={() => open({ id: 'deck' })}>View deck: {run.deck.length}</Button>
        <Button kind="primary" class="big leave" onClick={() => game.leave()}><Cut text="Leave shop" /></Button>
      </div>
      <section class="shop-vices">
        <h2><Say text="Your [vice|vices]" /> {run.vices.length}/{run.viceSlots}</h2>
        <ViceBar run={run} onSell={(i) => game.sellVice(i)} movable />
      </section>
    </Screen>
  );
}
