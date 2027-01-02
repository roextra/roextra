const PAGE = "#item-details-container .page-content", GRID = `${PAGE}>div:has(>.clearfix>#item-info-container-frontend)`, TOP = "calc(var(--rx-top) + 24px)";
const PICTURE = `${PAGE} .item-details-thumbnail-container`, INFO = `${PAGE} #item-info-container-frontend`, FACTS = `${INFO} #item-details`, ONE_FACT = `${FACTS}>.item-info-row-container:not(.toggle-target)`;
const READ_OUT_ONLY = "position:absolute!important;width:1px!important;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap";

export const SHOWROOM = `
@media (width>=1000px){
body{--rx-item-page:1312px}
#content:has(>#item-details-container),#item-details-container>.content{max-width:calc(var(--rx-item-page) + 184px)!important}
${PAGE}{max-width:var(--rx-item-page)!important;width:auto!important;margin-inline:auto}
${GRID}{display:grid;grid-template-columns:minmax(0,760fr) minmax(360px,504fr);grid-template-rows:auto auto 1fr;column-gap:48px;align-items:start}
:where(${GRID})>*{grid-column:1/-1;min-width:0}
${GRID}>br{display:none}
${GRID}>.clearfix{display:contents}
${GRID}>.clearfix:is(::before,::after){display:none}
${PAGE} :is(#item-thumbnail-container-frontend,#favorites-button){grid-column:1;grid-row:1/4;align-self:stretch;margin-bottom:24px}
${INFO}{grid-column:2;grid-row:1}
${PAGE} #rx-item{grid-column:2;grid-row:2;margin-top:16px}
${PAGE} #rx-item::part(card){margin:0;padding:0;border:solid var(--rx-line);border-width:1px 0;border-radius:0;background:none;box-shadow:none}
${PAGE} #item-report-button-frontend{grid-column:2;grid-row:3;align-self:end;margin:12px 0 0}
${PAGE} #item-report-button-frontend button{padding-inline:0!important}

${PICTURE}{position:sticky!important;top:${TOP};float:none!important;width:100%!important;height:auto!important;aspect-ratio:1;max-height:min(720px,100vh - var(--rx-top) - 48px);min-height:420px;margin:0!important;border-radius:24px;background:var(--rx-floor);overflow:hidden}
${PICTURE} :is(.thumbnail-holder,.thumbnail-2d-container){display:block;width:100%!important;height:100%!important;background:none!important}
${PICTURE} .thumbnail-holder{box-sizing:border-box;padding:24px 24px 76px}
${PICTURE} .thumbnail-2d-container img{width:100%;height:100%;object-fit:contain}
${PICTURE} .restriction-icon{position:relative;left:20px;bottom:24px}
${PAGE} #favorites-button{z-index:7;justify-self:end;margin:20px 20px 44px;pointer-events:none}
${PAGE} #favorites-button>*{position:sticky;top:calc(${TOP} + 20px);height:44px;box-sizing:border-box;padding:8px 14px 8px 10px;border-radius:var(--rx-r2);background:var(--rx-surface-2);pointer-events:auto}
${PAGE} #favorites-button li{display:block;margin:0}

${INFO} :is(.item-details-info-content,.left,.price-info,.item-details-section){float:none!important;width:100%!important;height:auto;max-width:none!important;margin:0;padding:0!important}
${INFO} .item-name-container{position:relative;display:block;width:100%;border:0!important;padding:0!important;margin:0}
${INFO} .item-name-container>.left{display:flex;flex-direction:column-reverse}
${INFO} .item-details-creator-container{min-height:42px;padding-inline-end:64px;display:flex;align-items:center;font-weight:600}
${INFO} .item-details-creator-container>:is(.community-creator-entrypoint,.text-label){margin-inline-start:-5px}
${INFO} .item-name-container>.right{position:absolute;inset:0 0 auto auto;width:auto!important;padding:0}
${INFO} .item-name-container #rx-item-tools{display:none}
${INFO} .item-details-name-row h1{margin:0;padding:0;font:800 40px/44px var(--rx-font);letter-spacing:-.015em;text-wrap:balance;overflow-wrap:anywhere}

${INFO} .item-name-container::after,${INFO} :is(.item-price-value,.item-info-row-container,.item-details-creator-container)::before,${INFO} :is(.item-price-value,.item-info-row-container)::after{display:none}
${FACTS}{display:flex;flex-flow:row wrap;gap:4px 18px;padding-top:24px!important}
${FACTS}>:is(.price-row-container,.toggle-target){flex:0 0 100%}
${FACTS} .price-row-container{position:relative}
${FACTS} .price-container-text{width:100%}
${FACTS} #edit-avatar-button{position:absolute;inset:0 0 auto auto}
${FACTS} .price-row-container .item-info-row-container{display:block;margin:0}
${FACTS} :is(.price-label,.toggle-target>.row-label){${READ_OUT_ONLY}}
${FACTS} .item-price-value{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;float:none;width:auto}
${FACTS} .item-price-value>[class*=icon-robux]{zoom:1.6;margin:0 0 0 -3px}
${FACTS} .item-price-value>:is(.text-robux-lg,.text:only-child){font:700 36px/40px var(--rx-font)}
${FACTS} .item-purchase-btns-container{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;width:100%;margin:20px 0 14px;padding:0}
${FACTS} .item-purchase-btns-container>.btn-container{width:auto;margin:0;padding:0}
${FACTS} .item-purchase-btns-container>.btn-container:only-child{grid-column:1/-1}
${FACTS} .item-purchase-btns-container button{width:100%;min-width:0;height:56px;margin:0;border-radius:14px;font-size:18px}
${FACTS} .item-purchase-btns-container .btn-container~.btn-container button{padding-inline:20px;border:0;background:var(--color-action-standard-background,var(--rx-press));color:var(--rx-text-strong)}
${ONE_FACT}{display:flex;gap:6px;width:auto;margin:0}
${ONE_FACT}>*{flex:none;float:none;width:auto;min-width:0;padding:0}
${ONE_FACT}>.row-label,${ONE_FACT}>.row-label *{color:var(--rx-text-muted);font-weight:400}
${ONE_FACT}>:not(.row-label){color:var(--rx-text-strong)}
${FACTS}>.toggle-target{margin:6px 0 0;color:var(--rx-text-muted)}
${FACTS} .toggle-target .row-content{float:none;width:100%;padding:0}
${FACTS} #item-details-description{color:inherit}
${FACTS} #item-details-description.content-height{max-height:48px}

${PAGE} .item-list-cards{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:16px;width:100%}
${PAGE} .item-list-container{padding-inline:0;background:none}
${PAGE} .item-list-carousel-title{padding:0}
${PAGE} .item-list-cards :is(.item-list-item-card,.item-card,.item-card-container,.item-card-link,.item-card-thumb-container){width:100%!important;max-width:none}
${PAGE} .item-list-cards .item-card{padding:0!important}
${PAGE} .item-list-cards :is(.thumbnail-2d-container,.thumbnail-2d-container img){width:100%!important;height:100%!important;background:none!important}
${PAGE} .item-list-cards .item-card-thumb-container :is(.item-card-thumb-container-inner,.item-card-thumb-container-inner>div){position:absolute;inset:0;width:100%;height:100%}
${PAGE} .item-list-cards .item-card-thumb-container{border-radius:16px;background:var(--rx-floor)!important}
}`;
