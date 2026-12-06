import { Router, type IRouter } from "express";
import healthRouter from "./health";
import radonRouter from "./radon";

const router: IRouter = Router();

router.use(healthRouter);
router.use(radonRouter);

export default router;
