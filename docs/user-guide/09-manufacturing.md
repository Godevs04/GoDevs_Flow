# Manufacturing

Demo business: *Kongu Precision Components*, Plant 1.

## Bills of materials

**Production → Bills of materials** defines what goes into a finished product: raw materials and semi-finished
parts per batch, the expected scrap for each, and operations with their labour and machine cost. The cost per
unit is worked out from current material costs.

![Bills of materials](screenshots/manufacturing-boms.png)

## Work orders

**Production → Work orders** follows a batch from plan to finished stock.

![Work orders](screenshots/manufacturing-work-orders.png)

1. **New work order** — product, quantity, due date and plant. Material requirements come from the BOM.
2. **Release** it to the floor.
3. **Issue material** — raw materials leave the store and their value moves into work-in-progress.
4. **Record output** after quality check: good quantity goes into finished stock; rejected quantity is recorded
   as scrap. Several partial outputs are allowed; tick **complete** on the last one to close the order.
5. The cost of the finished goods is the material issued plus operation and overhead costs, moved out of
   work-in-progress, so the WIP account returns to zero when the order closes.

The progress bar and *material issued* column on the list show where every order stands.
