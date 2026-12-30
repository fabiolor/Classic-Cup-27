(timeout 110 node shot.cjs '1-sole-uccellino-colpito=>w=sole&v=gioco&birds=6&hit=1&hitx=1&hity=6&hitz=-1' '2-sole-barella=>w=sole&v=barella&birds=5&sun=-0.35,0.75,0.5' '3-fine-partita-ombra-lunga=>w=sera&v=gioco' '4-pioggia=>w=pioggia&v=gioco')&
wait
timeout 110 node shot.cjs '5-pioggia-da-vicino=>w=pioggia&v=eroe&a=0.1&h=2.1&d=3&ox=9&oz=-3&ly=0.7' '6-fango=>w=fango&v=eroe' '7-neve=>w=neve&v=gioco' '8-ghiaccio=>w=ghiaccio&v=eroe&a=0.1&h=2.4&d=2'
